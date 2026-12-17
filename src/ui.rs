use super::*;
use egui::{
    vec2, Align, Button, ComboBox, Frame, Layout, ScrollArea, SidePanel, Stroke, TextEdit,
    TopBottomPanel,
};
fn primary(ui: &mut Ui, title: &str) -> bool {
    ui.add(Button::new(RichText::new(title).color(Color32::WHITE).strong()).fill(BLUE))
        .clicked()
}
fn history(ui: &mut Ui, list: &[PathBuf], pick: &mut Option<PathBuf>) {
    if list.is_empty() {
        ui.weak("Chưa có tệp");
    }
    for path in list {
        if ui
            .add(Button::new(name(path)).frame(false).truncate())
            .on_hover_text(path.display().to_string())
            .clicked()
        {
            *pick = Some(path.clone());
            ui.close()
        }
    }
}
pub fn font_menu(ui: &mut Ui, v: &V) -> Option<V> {
    let mut next = None;
    ComboBox::from_id_salt("font")
        .selected_text(s(v))
        .width(148.)
        .show_ui(ui, |ui| {
            for font in paper::names() {
                if ui.selectable_label(v == font, font).clicked() {
                    next = Some(json!(font))
                }
            }
        });
    next
}
pub fn color_menu(ui: &mut Ui, v: &V) -> Option<V> {
    let c = Color32::from_hex(s(v)).unwrap_or(Color32::BLACK);
    let mut rgb = [c.r(), c.g(), c.b()];
    ui.color_edit_button_srgb(&mut rgb)
        .changed()
        .then(|| json!(format!("#{:02X}{:02X}{:02X}", rgb[0], rgb[1], rgb[2])))
}
impl App {
    pub fn menu(&mut self, ctx: &egui::Context) -> Result<(), String> {
        let mut open = None;
        let mut action = "";
        TopBottomPanel::top("menu")
            .frame(
                Frame::new()
                    .fill(BLUE)
                    .inner_margin(egui::Margin::symmetric(12, 6)),
            )
            .show(ctx, |ui| {
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing.x = 4.;
                    ui.label(
                        RichText::new("DocFormat")
                            .size(18.)
                            .strong()
                            .color(Color32::WHITE),
                    );
                    ui.add_space(10.);
                    ui.menu_button(RichText::new("Tệp").color(BLUE), |ui| {
                        ui.set_min_width(205.);
                        for (label, a) in [
                            ("Tạo mới             Ctrl+N", "new"),
                            ("Mở DOCX           Ctrl+O", "pick"),
                            ("Lưu bản sao      Ctrl+S", "save"),
                        ] {
                            if ui
                                .add_enabled(a != "save" || self.ed.is_some(), Button::new(label))
                                .clicked()
                            {
                                action = a;
                                ui.close()
                            }
                        }
                        ui.separator();
                        ui.menu_button("Gần đây", |ui| {
                            history(ui, &self.history.recent, &mut open)
                        });
                        ui.menu_button("Đã lưu", |ui| {
                            history(ui, &self.history.saved, &mut open)
                        });
                        ui.separator();
                        if ui.button("Cài đặt").clicked() {
                            action = "settings";
                            ui.close()
                        }
                        if ui
                            .add_enabled(self.ed.is_some(), Button::new("Đóng tài liệu"))
                            .clicked()
                        {
                            action = "close";
                            ui.close()
                        }
                    });
                    if let Some(ed) = &mut self.ed {
                        for (i, label) in ["Trang đầu", "Chèn", "Bố trí", "Xem lại", "Xem"]
                            .iter()
                            .enumerate()
                        {
                            let current = self.tools.tab == i;
                            if ui
                                .add(
                                    Button::new(RichText::new(*label).color(if current {
                                        BLUE
                                    } else {
                                        Color32::WHITE
                                    }))
                                    .fill(if current {
                                        Color32::WHITE
                                    } else {
                                        BLUE
                                    }),
                                )
                                .clicked()
                            {
                                self.tools.tab = i
                            }
                        }
                        ui.add_space(6.);
                        ui.add_sized(
                            [((ui.available_width() - 300.).clamp(65., 320.)), 26.],
                            egui::Label::new(
                                RichText::new(format!(
                                    "{}{}",
                                    if ed.dirty() { "* " } else { "" },
                                    ed.name
                                ))
                                .color(Color32::WHITE),
                            )
                            .truncate(),
                        )
                        .on_hover_text(&ed.name);
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            if ui
                                .add(
                                    Button::new(RichText::new("Lưu bản sao").color(BLUE))
                                        .fill(Color32::WHITE),
                                )
                                .clicked()
                            {
                                action = "save"
                            }
                            for (label, cmd, enabled) in [
                                ("Cài đặt", "settings", true),
                                ("Làm lại", "redo", ed.can_redo()),
                                ("Hoàn tác", "undo", ed.can_undo()),
                            ] {
                                if ui
                                    .add_enabled(
                                        enabled,
                                        Button::new(RichText::new(label).color(Color32::WHITE))
                                            .fill(BLUE),
                                    )
                                    .clicked()
                                {
                                    action = cmd
                                }
                            }
                        });
                    } else {
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            if ui
                                .add(
                                    Button::new(RichText::new("Cài đặt").color(BLUE))
                                        .fill(Color32::WHITE),
                                )
                                .clicked()
                            {
                                action = "settings"
                            }
                        });
                    }
                });
            });
        if open.is_some() {
            return self.open(open);
        }
        match action {
            "pick" => self.pick()?,
            "new" => self.open(None)?,
            "save" => self.save()?,
            "close" if self.can_leave() => self.ed = None,
            "undo" | "redo" => {
                if let Some(ed) = &mut self.ed {
                    ed.undo(action == "redo")?
                }
            }
            "settings" => self.open_settings(),
            _ => {}
        }
        Ok(())
    }
    pub fn welcome(&mut self, ctx: &egui::Context) -> Result<(), String> {
        let mut open = None;
        let mut new = false;
        let mut pick = false;
        let mut forget = None;
        egui::CentralPanel::default()
            .frame(Frame::new().fill(BG))
            .show(ctx, |ui| {
                ScrollArea::vertical().show(ui, |ui| {
                    ui.add_space(42.);
                    ui.horizontal_top(|ui| {
                        ui.add_space(((ui.available_width() - 890.) * 0.5).max(12.));
                        ui.vertical(|ui|{
 ui.set_max_width(ui.available_width().min(875.));
 ui.label(RichText::new("Tài liệu của bạn").color(BLUE).size(30.).strong());
 let hint = "Mở hoặc kéo tệp .docx vào cửa sổ để chỉnh sửa và kiểm tra định dạng.";
 ui.label(RichText::new(hint).color(SUB).size(16.));
 ui.add_space(18.);
 ui.horizontal(|ui|{
 ui.spacing_mut().button_padding=vec2(20.,10.);
 pick=primary(ui,"Mở tài liệu    Ctrl+O");new=ui.button("Tạo tài liệu mới    Ctrl+N").clicked();
 });
 ui.add_space(24.);
 ui.columns(2, |cols| {
     recent_files(&mut cols[0], "Gần đây", &self.history.recent, &mut open, &mut forget);
     recent_files(&mut cols[1], "Bản đã lưu", &self.history.saved, &mut open, &mut forget);
 });
 ui.add_space(16.);ui.weak(concat!("DocFormat Desktop    v",env!("CARGO_PKG_VERSION")));
 });
                    });
                });
            });
        if new {
            return self.open(None);
        }
        if pick {
            return self.pick();
        }
        if open.is_some() {
            return self.open(open);
        }
        if forget.is_some() {
            self.history.change("forget", forget.as_deref())?;
            self.history.save(&self.dir)?
        }
        Ok(())
    }
    pub fn ribbon(&mut self, ctx: &egui::Context) -> Result<(), String> {
        let Some(ed) = &mut self.ed else {
            return Ok(());
        };
        let mut settings = false;
        let t = &mut self.tools;
        let prefs = &mut self.prefs;
        TopBottomPanel::top("ribbon")
            .frame(
                Frame::new()
                    .inner_margin(egui::Margin::symmetric(12, 7))
                    .fill(Color32::WHITE),
            )
            .show(ctx, |ui| -> Result<(), String> {
                ui.horizontal_wrapped(|ui| -> Result<(), String> {
                    ui.spacing_mut().item_spacing.x = 5.;
                    if t.tab <= 2 && !prefs.editing {
                        ui.label("Chế độ chỉ xem");
                        if primary(ui, "Bật chỉnh sửa") {
                            prefs.editing = true
                        }
                        return Ok(());
                    }
                    match t.tab {
                        0 => home(ui, ed)?,
                        1 => insert(ui, ed, t)?,
                        2 => layout(ui, ed)?,
                        3 => {
                            if primary(ui, "Kiểm tra lại") {
                                ed.scan(ctx, &self.cfg, true)?;
                                prefs.panel = true;
                                t.outline = false
                            }
                            if ui.button("Sửa tất cả lỗi có thể sửa").clicked() {
                                fix_all(ed, ctx, &self.cfg)?
                            }
                            if ui.button("Quy tắc định dạng").clicked() {
                                settings = true
                            }
                            if ui.button("Xuất báo cáo").clicked() {
                                ed.scan(ctx, &self.cfg, true)?;
                                report(ed)?
                            }
                            if ui.button("Tìm và thay thế").clicked() {
                                t.find = true
                            }
                        }
                        _ => {
                            ui.checkbox(&mut prefs.editing, "Chỉnh sửa");
                            ui.checkbox(&mut prefs.marks, "Đánh dấu lỗi");
                            ui.checkbox(&mut prefs.panel, "Bảng bên");
                            if ui.button("Mục lục").clicked() {
                                prefs.panel = true;
                                t.outline = true
                            }
                            if ui.button("100%").clicked() {
                                prefs.fit = false;
                                prefs.zoom = 1.
                            }
                            if ui.button("Vừa chiều rộng").clicked() {
                                prefs.fit = true;
                            }
                        }
                    }
                    Ok(())
                })
                .inner?;
                if t.find {
                    ui.separator();
                    ui.horizontal_wrapped(|ui| -> Result<(), String> {
                        let search = ui.add(
                            TextEdit::singleline(&mut t.needle)
                                .id(egui::Id::new("find"))
                                .desired_width(190.)
                                .hint_text("Tìm chính xác"),
                        );
                        if ui.button("Tìm tiếp").clicked()
                            || (search.lost_focus()
                                && ui.input(|i| i.key_pressed(egui::Key::Enter)))
                        {
                            ed.find(&t.needle)?
                        }
                        ui.add(
                            TextEdit::singleline(&mut t.replacement)
                                .desired_width(190.)
                                .hint_text("Thay bằng"),
                        );
                        if ui
                            .add_enabled(
                                prefs.editing && !t.needle.is_empty(),
                                Button::new("Thay tất cả"),
                            )
                            .clicked()
                        {
                            let n = ed.change(|d| d.replace_all(0, &t.needle, &t.replacement))?;
                            t.status = format!("Đã thay {n} vị trí");
                            ed.range = 0..0;
                        }
                        if ui.button("Đóng").clicked() {
                            t.find = false
                        }
                        Ok(())
                    })
                    .inner?;
                }
                Ok(())
            })
            .inner?;
        if settings {
            self.open_settings()
        }
        Ok(())
    }
    pub fn status(&mut self, ctx: &egui::Context) -> Result<(), String> {
        let Some(ed) = &self.ed else { return Ok(()) };
        TopBottomPanel::bottom("status").show(ctx, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.label(format!(
                    "Trang {} / {}     {} từ",
                    ed.page, ed.pages, ed.words
                ));
                ui.separator();
                if ui.link(format!("{} vấn đề", ed.issues().len())).clicked() {
                    self.prefs.panel = !self.prefs.panel;
                    self.tools.outline = false
                }
                if ui.link("Tìm").clicked() {
                    self.tools.find = !self.tools.find
                }
                if !ed.range.is_empty() {
                    ui.label(format!("Đã chọn {} ký tự", ed.range.len()));
                }
                if ed.doc.paragraphs.get(ed.index).is_some_and(|p| !p.writable) {
                    ui.weak("Đối tượng chỉ xem");
                }
                if !self.tools.status.is_empty() && !ed.dirty() {
                    ui.add(egui::Label::new(&self.tools.status).truncate());
                }
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    ui.label(format!("{:.0}%", self.prefs.zoom * 100.));
                    if ui
                        .add(egui::Slider::new(&mut self.prefs.zoom, 0.45..=2.).show_value(false))
                        .changed()
                    {
                        self.prefs.fit = false
                    }
                    ui.checkbox(&mut self.prefs.editing, "Chỉnh sửa");
                });
            });
        });
        Ok(())
    }
    pub fn panel(&mut self, ctx: &egui::Context) -> Result<(), String> {
        let Some(ed) = &mut self.ed else {
            return Ok(());
        };
        let t = &mut self.tools;
        let mut jump = None;
        let mut fix = None;
        let mut all = false;
        SidePanel::right("inspector")
            .resizable(true)
            .default_width(325.)
            .width_range(245.0..=520.)
            .show(ctx, |ui| {
                ui.add_space(8.);
                ui.horizontal(|ui| {
                    ui.selectable_value(
                        &mut t.outline,
                        false,
                        format!("Kiểm tra ({})", ed.issues().len()),
                    );
                    ui.selectable_value(&mut t.outline, true, "Mục lục");
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        if ui.small_button("×").clicked() {
                            self.prefs.panel = false
                        }
                    });
                });
                ui.separator();
                if t.outline {
                    ScrollArea::vertical().id_salt("outline").show(ui, |ui| {
                        let mut found = false;
                        for (i, p) in ed.doc.paragraphs.iter().enumerate() {
                            let level = s(&p.style["namedStyleType"]);
                            if level.starts_with("HEADING") || level == "TITLE" {
                                found = true;
                                if ui
                                    .add(Button::new(&p.text).wrap().selected(ed.index == i))
                                    .clicked()
                                {
                                    jump = Some(i)
                                }
                            }
                        }
                        if !found {
                            ui.weak("Gán Heading cho đoạn để tạo mục lục.");
                        }
                    });
                    return;
                }
                ui.horizontal(|ui| {
                    if primary(ui, "Sửa tất cả") {
                        all = true
                    }
                    ui.checkbox(&mut t.only_fixable, "Có thể sửa");
                });
                ui.add(
                    TextEdit::singleline(&mut t.filter)
                        .hint_text("Lọc lỗi theo tên hoặc nội dung")
                        .desired_width(f32::INFINITY),
                );
                ui.add_space(6.);
                if ed.issues().is_empty() {
                    ui.label("Không tìm thấy vấn đề trong phạm vi kiểm tra.");
                }
                let needle = t.filter.to_lowercase();
                ScrollArea::vertical().id_salt("issues").show(ui, |ui| {
                    for (idx, it) in ed.issues().iter().enumerate() {
                        let can = it["fixable"] == true;
                        if (t.only_fixable && !can)
                            || !["title", "description", "snippet"]
                                .iter()
                                .any(|k| s(&it[k]).to_lowercase().contains(&needle))
                        {
                            continue;
                        }
                        let at = it["paragraphIndex"].as_u64().map(|v| v as usize);
                        ui.push_id(idx, |ui| {
                            Frame::new()
                                .inner_margin(10)
                                .corner_radius(6.)
                                .fill(if at == Some(ed.index) {
                                    Color32::from_rgb(239, 246, 255)
                                } else {
                                    Color32::WHITE
                                })
                                .stroke(Stroke::new(1_f32, Color32::from_rgb(214, 223, 235)))
                                .show(ui, |ui| {
                                    ui.set_min_width(ui.available_width());
                                    ui.label(RichText::new(s(&it["title"])).strong().color(BLUE));
                                    if !s(&it["snippet"]).is_empty() {
                                        ui.add(
                                            egui::Label::new(
                                                RichText::new(s(&it["snippet"]))
                                                    .italics()
                                                    .color(SUB),
                                            )
                                            .truncate(),
                                        );
                                    }
                                    ui.label(s(&it["description"]));
                                    let (cur, expected) =
                                        (s(&it["currentValue"]), s(&it["expectedValue"]));
                                    if !expected.is_empty() {
                                        ui.label(
                                            RichText::new(format!("{cur}  →  {expected}"))
                                                .color(SUB),
                                        );
                                    }
                                    ui.horizontal(|ui| {
                                        if let Some(i) = at {
                                            if ui.link(format!("Đoạn {}", i + 1)).clicked() {
                                                jump = Some(i)
                                            }
                                        }
                                        if can && ui.button("Sửa lỗi").clicked() {
                                            fix = Some(it.clone())
                                        }
                                    });
                                });
                            ui.add_space(5.);
                        });
                    }
                });
            });
        if let Some(i) = jump {
            ed.goto(i, 0..0)
        }
        if let Some(it) = fix {
            ed.change(|d| d.apply(it["fixActions"].as_array().unwrap()))?
        }
        if all {
            fix_all(ed, ctx, &self.cfg)?
        }
        Ok(())
    }
}
fn fix_all(ed: &mut Editor, ctx: &egui::Context, cfg: &V) -> Result<(), String> {
    ed.scan(ctx, cfg, true)?;
    let actions: Vec<_> = ed
        .issues()
        .iter()
        .filter(|it| it["fixable"] == true)
        .filter_map(|it| it["fixActions"].as_array())
        .flatten()
        .cloned()
        .collect();
    if !actions.is_empty() {
        ed.change(|d| d.apply(&actions))?
    }
    Ok(())
}
fn report(ed: &Editor) -> Result<(), String> {
    if let Some(path) = FileDialog::new()
        .set_file_name("Kiem-tra.md")
        .add_filter("Markdown", &["md"])
        .save_file()
    {
        let mut data = format!("# {}\n\n{} vấn đề\n", ed.name, ed.issues().len());
        for it in ed.issues() {
            let at = it["paragraphIndex"]
                .as_u64()
                .map(|i| format!("Đoạn {}", i + 1))
                .unwrap_or_else(|| "Trang".into());
            data += &format!(
                "\n- **{} · {}** {}  \n  {}\n",
                at,
                s(&it["title"]),
                s(&it["description"]),
                s(&it["snippet"])
            );
        }
        files::replace(&path, data.as_bytes()).map_err(|e| e.to_string())?
    }
    Ok(())
}
fn home(ui: &mut Ui, ed: &mut Editor) -> Result<(), String> {
    let v = ed.style();
    if let Some(font) = font_menu(ui, &v["font"]) {
        ed.format(json!({"font":font}))?
    }
    let mut size = number(&v["sizePt"], 13.);
    if ui
        .add(
            egui::DragValue::new(&mut size)
                .range(5.0..=144.)
                .speed(0.5)
                .suffix(" pt"),
        )
        .changed()
    {
        ed.format(json!({"sizePt":size}))?
    }
    for (key, label, tip) in [
        ("bold", "B", "Đậm · Ctrl+B"),
        ("italic", "I", "Nghiêng · Ctrl+I"),
        ("underline", "U", "Gạch chân · Ctrl+U"),
        ("strike", "S", "Gạch ngang"),
        ("uppercase", "AA", "Viết hoa"),
        ("highlight", "Tô", "Tô sáng"),
    ] {
        let active = v[key] == true;
        let text = RichText::new(label).size(15.).color(BLUE);
        let text = match key {
            "bold" => text.strong(),
            "italic" => text.italics(),
            "underline" => text.underline(),
            "strike" => text.strikethrough(),
            _ => text,
        };
        if ui
            .selectable_label(active, text)
            .on_hover_text(tip)
            .clicked()
        {
            ed.format(json!({key:!active}))?
        }
    }
    if let Some(color) = color_menu(ui, &v["color"]) {
        ed.format(json!({"color":color}))?
    }
    ui.separator();
    let styles = [
        ("NORMAL_TEXT", "Văn bản"),
        ("TITLE", "Tiêu đề"),
        ("SUBTITLE", "Tiêu đề phụ"),
        ("HEADING_1", "Heading 1"),
        ("HEADING_2", "Heading 2"),
        ("HEADING_3", "Heading 3"),
        ("HEADING_4", "Heading 4"),
        ("HEADING_5", "Heading 5"),
        ("HEADING_6", "Heading 6"),
    ];
    let selected = styles
        .iter()
        .find(|(key, _)| v["namedStyleType"] == *key)
        .map_or("Văn bản", |(_, label)| label);
    let mut patch = json!({});
    ComboBox::from_id_salt("style")
        .selected_text(selected)
        .show_ui(ui, |ui| {
            for (key, label) in styles {
                if ui.selectable_label(selected == label, label).clicked() {
                    patch["namedStyleType"] = json!(key)
                }
            }
        });
    for (key, label) in [
        ("Left", "Trái"),
        ("Center", "Giữa"),
        ("Right", "Phải"),
        ("Justify", "Đều"),
    ] {
        if ui.selectable_label(v["alignment"] == key, label).clicked() {
            patch["alignment"] = json!(key)
        }
    }
    ComboBox::from_id_salt("spacing")
        .width(62.)
        .selected_text(format!("↕ {:.2}", number(&v["lineSpacing"], 1.)))
        .show_ui(ui, |ui| {
            for n in [1., 1.15, 1.25, 1.3, 1.5, 2., 2.5, 3.] {
                if ui.button(n.to_string()).clicked() {
                    patch["lineSpacing"] = json!(n);
                    ui.close()
                }
            }
        });
    if patch != json!({}) {
        ed.paragraph(patch)?
    }
    for (key, label) in [("bullet", "•  •  •"), ("numbered", "1. 2.")] {
        if ui
            .selectable_label(v["listType"] == key, label)
            .on_hover_text("Danh sách")
            .clicked()
        {
            let i = ed.index;
            ed.change(|d| d.set_list(i, key))?
        }
    }
    Ok(())
}
fn insert(ui: &mut Ui, ed: &mut Editor, t: &mut Tools) -> Result<(), String> {
    if ui.button("Ảnh").clicked() {
        if let Some(path) = FileDialog::new()
            .add_filter("Hình ảnh", &["png", "jpg", "jpeg"])
            .pick_file()
        {
            if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 20 * 1024 * 1024 {
                return Err("Ảnh lớn hơn 20 MB.".into());
            }
            let bytes = fs::read(path).map_err(|e| e.to_string())?;
            let (w, h) = paper::decode(&bytes)?.dimensions();
            ed.insert(|d, i, at| d.picture(i, at, bytes, w, h))?
        }
    }
    ui.separator();
    ui.label("Hàng");
    ui.add(egui::DragValue::new(&mut t.rows).range(1..=50));
    ui.label("Cột");
    ui.add(egui::DragValue::new(&mut t.cols).range(1..=12));
    if primary(ui, "Chèn bảng") {
        ed.insert(|d, i, at| d.table_at(i, at, t.rows, t.cols))?
    }
    ui.separator();
    if ui
        .button("Ngắt trang")
        .on_hover_text("Ctrl+Enter")
        .clicked()
    {
        ed.split(true)?
    }
    if ui.button("Đường kẻ").clicked() {
        ed.insert(Document::line)?
    }
    let mut symbol = None;
    ui.menu_button("Ký hiệu", |ui| {
        ui.horizontal_wrapped(|ui| {
            ui.set_max_width(225.);
            for c in "©®™°±×÷≤≥≠≈∞πΣ∆µΩ→←↑↓✓•§".chars() {
                if ui.button(c.to_string()).clicked() {
                    symbol = Some(c);
                    ui.close()
                }
            }
        });
    });
    if let Some(c) = symbol {
        let i = ed.index;
        let r = ed.range.clone();
        let p = ed.doc.paragraphs.get(i).ok_or("Chọn một đoạn văn bản.")?;
        let text = p
            .text
            .chars()
            .take(r.start)
            .chain([c])
            .chain(p.text.chars().skip(r.end))
            .collect::<String>();
        ed.change(|d| d.type_text(i, &text, &V::Null))?;
        ed.goto(i, r.start + 1..r.start + 1)
    }
    Ok(())
}
fn layout(ui: &mut Ui, ed: &mut Editor) -> Result<(), String> {
    let l = &ed.doc.layout;
    let w = number(&l["pageWidthCm"], 21.);
    let h = number(&l["pageHeightCm"], 29.7);
    let mut page = json!({});
    let mut para = json!({});
    let st = ed.style();
    for (label, x, y) in [
        ("A4", 21., 29.7),
        ("Letter", 21.59, 27.94),
        ("Xoay trang", h, w),
    ] {
        if ui.button(label).clicked() {
            page["paperWidthCm"] = json!(x);
            page["paperHeightCm"] = json!(y)
        }
    }
    ui.separator();
    ui.label("Lề (cm)");
    for (key, label) in [
        ("marginLeftCm", "Trái"),
        ("marginRightCm", "Phải"),
        ("marginTopCm", "Trên"),
        ("marginBottomCm", "Dưới"),
    ] {
        ui.label(label);
        let mut n = number(&l[key], 2.);
        if ui
            .add(egui::DragValue::new(&mut n).range(0.0..=8.).speed(0.1))
            .changed()
        {
            page[key] = json!(n)
        }
    }
    ui.separator();
    for (key, label) in [
        ("firstLineIndentCm", "Đầu dòng (cm)"),
        ("indentLeftCm", "Lùi trái (cm)"),
        ("beforePt", "Trước (pt)"),
        ("afterPt", "Sau (pt)"),
    ] {
        ui.label(label);
        let mut n = number(&st[key], 0.);
        if ui
            .add(
                egui::DragValue::new(&mut n)
                    .range(0.0..=if key.ends_with("Cm") { 10. } else { 100. })
                    .speed(0.1),
            )
            .changed()
        {
            para[key] = json!(n)
        }
    }
    if page != json!({}) {
        page["type"] = json!("updatePageLayout");
        ed.change(|d| d.apply(&[page]))?
    }
    if para != json!({}) {
        ed.paragraph(para)?
    }
    Ok(())
}

fn recent_files(
    ui: &mut Ui,
    title: &str,
    list: &[PathBuf],
    open: &mut Option<PathBuf>,
    forget: &mut Option<PathBuf>,
) {
    Frame::new()
        .fill(Color32::WHITE)
        .corner_radius(8.)
        .inner_margin(18)
        .show(ui, |ui| {
            ui.set_min_width(ui.available_width());
            ui.set_min_height(200.);
            ui.label(RichText::new(title).size(19.).strong());
            ui.add_space(8.);
            if list.is_empty() {
                ui.label(RichText::new("Chưa có tệp").color(SUB));
            }
            for path in list {
                ui.separator();
                ui.horizontal(|ui| {
                    let file = Button::new(RichText::new(name(path)).color(BLUE))
                        .truncate()
                        .frame(false);
                    let response = ui.add_sized([ui.available_width() - 40., 30.], file);
                    if response.on_hover_text(path.display().to_string()).clicked() {
                        *open = Some(path.clone())
                    }
                    if ui
                        .small_button("×")
                        .on_hover_text("Gỡ khỏi lịch sử")
                        .clicked()
                    {
                        *forget = Some(path.clone())
                    }
                });
            }
        });
}

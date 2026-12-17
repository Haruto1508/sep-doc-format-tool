use super::*;
use crate::ui::{color_menu, font_menu};
pub struct Settings {
    draft: V,
    pub(crate) tab: usize,
    component: usize,
    remember: bool,
}
fn num(
    ui: &mut Ui,
    label: &str,
    v: &mut V,
    base: &V,
    range: std::ops::RangeInclusive<f32>,
    step: f64,
) {
    ui.label(label);
    let mut n = number(v, number(base, 0.));
    if ui
        .add(egui::DragValue::new(&mut n).range(range).speed(step))
        .changed()
    {
        *v = json!(n)
    }
    ui.end_row()
}
fn toggle(ui: &mut Ui, label: &str, parent: &mut V, key: &str, default: bool) {
    let mut b = parent[key].as_bool().unwrap_or(default);
    if ui.checkbox(&mut b, label).changed() {
        parent[key] = json!(b)
    }
}
fn color(ui: &mut Ui, label: &str, parent: &mut V, key: &str, base: &V) {
    ui.label(label);
    ui.horizontal(|ui| {
        let c = if parent[key].is_string() {
            &parent[key]
        } else {
            base
        };
        let selected = color_menu(ui, c);
        ui.label(s(c));
        if let Some(new) = selected {
            parent[key] = new
        }
    });
    ui.end_row()
}
fn grid(ui: &mut Ui, body: impl FnOnce(&mut Ui)) {
    egui::Grid::new("values").spacing([26., 7.]).show(ui, body);
}
fn component(ui: &mut Ui, st: &mut Settings) {
    let list = rules::SPEC["styles"].as_array().unwrap();
    egui::ComboBox::from_label("Kiểu văn bản")
        .width(260.)
        .selected_text(s(&list[st.component]["name"]))
        .show_ui(ui, |ui| {
            for (i, v) in list.iter().enumerate() {
                ui.selectable_value(&mut st.component, i, s(&v["name"]));
            }
        });
    ui.add_space(8.);
    let id = s(&list[st.component]["id"]);
    let sid = s(&list[st.component]["spacingId"]);
    let effective = rules::effective(&st.draft);
    let base = &effective["rules"][id];
    let space = &effective["spacing"][id];
    grid(ui, |ui| {
        let v = &mut st.draft["components"][id];
        ui.label("Phông chữ");
        if let Some(f) = font_menu(ui, &base["font"]) {
            v["font"] = f
        }
        ui.end_row();
        color(ui, "Màu chữ riêng", v, "color", &base["color"]);
        num(
            ui,
            "Cỡ chữ (pt)",
            &mut v["sizePt"],
            &base["sizePt"],
            5.0..=144.,
            0.5,
        );
        ui.label("Căn lề");
        ui.horizontal(|ui| {
            for (k, label) in [
                ("Left", "Trái"),
                ("Center", "Giữa"),
                ("Right", "Phải"),
                ("Justify", "Đều"),
            ] {
                if ui.selectable_label(base["alignment"] == k, label).clicked() {
                    v["alignment"] = json!(k)
                }
            }
        });
        ui.end_row();
        ui.label("Kiểu chữ");
        ui.horizontal(|ui| {
            for (k, label) in [
                ("bold", "Đậm"),
                ("italic", "Nghiêng"),
                ("underline", "Gạch chân"),
                ("uppercase", "In hoa"),
            ] {
                toggle(ui, label, v, k, base[k] == true)
            }
        });
        ui.end_row();
        let sp = &mut st.draft["spacing"][sid];
        num(
            ui,
            "Giãn dòng",
            &mut sp["lineSpacing"],
            &space["lineSpacing"],
            0.5..=4.,
            0.05,
        );
        for (k, label) in [
            ("beforePt", "Trước đoạn (pt)"),
            ("afterPt", "Sau đoạn (pt)"),
        ] {
            num(ui, label, &mut sp[k], &space[k], 0.0..=150., 1.)
        }
    });
    ui.weak(format!(
        "Khoảng cách áp dụng cho nhóm {}",
        s(&space["name"])
    ));
    if ui
        .button("Dùng lại giá trị mặc định của kiểu này")
        .clicked()
    {
        for (k, key) in [("components", id), ("spacing", sid)] {
            st.draft[k].as_object_mut().unwrap().remove(key);
        }
    }
}
impl Settings {
    fn fields(&mut self, ui: &mut Ui) {
        let g = &mut self.draft["general"];
        match self.tab {
            0 => {
                grid(ui, |ui| {
                    ui.label("Phông chữ chung");
                    if let Some(f) = font_menu(ui, &g["defaultFont"]) {
                        g["defaultFont"] = f
                    }
                    ui.end_row();
                    color(ui, "Màu văn bản", g, "defaultColor", &json!("#000000"));
                    color(
                        ui,
                        "Màu tiêu đề",
                        g,
                        "defaultHeadingColor",
                        &json!("#000000"),
                    );
                    num(
                        ui,
                        "Cỡ chữ nội dung (pt)",
                        &mut g["defaultBodySizePt"],
                        &json!(13),
                        5.0..=144.,
                        0.5,
                    );
                    let mut skip = g["skipFirstPagesCount"].as_u64().unwrap_or(0);
                    ui.label("Bỏ qua số trang đầu");
                    if ui
                        .add(egui::DragValue::new(&mut skip).range(0..=999))
                        .changed()
                    {
                        g["skipFirstPagesCount"] = json!(skip)
                    }
                    ui.end_row();
                });
                ui.add_space(8.);
                toggle(ui, "Kiểm tra số trang", g, "checkPageNumber", true);
                toggle(
                    ui,
                    "Yêu cầu chú thích hình",
                    g,
                    "requireFigureCaption",
                    true,
                );
                toggle(
                    ui,
                    "Cảnh báo ảnh trong tiêu đề",
                    g,
                    "disallowImageInHeading",
                    true,
                );
                ui.checkbox(&mut self.remember, "Ghi nhớ các tệp gần đây và bản đã lưu");
                if !self.remember {
                    ui.weak("Lưu cài đặt sẽ xóa danh sách lịch sử trên máy.");
                }
            }
            1 => component(ui, self),
            2 => grid(ui, |ui| {
                for (k, label) in [
                    ("paperWidthCm", "Rộng"),
                    ("paperHeightCm", "Cao"),
                    ("marginLeftCm", "Lề trái"),
                    ("marginRightCm", "Lề phải"),
                    ("marginTopCm", "Lề trên"),
                    ("marginBottomCm", "Lề dưới"),
                    ("headerDistanceCm", "Đầu trang"),
                    ("footerDistanceCm", "Chân trang"),
                    ("firstLineIndentCm", "Thụt đầu dòng"),
                    ("headingIndentCm", "Lùi tiêu đề"),
                    ("bulletIndentCm", "Lùi danh sách"),
                    ("bulletHangingIndentCm", "Thụt treo danh sách"),
                    ("referenceHangingIndentCm", "Thụt treo tham khảo"),
                ] {
                    num(
                        ui,
                        &format!("{label} (cm)"),
                        &mut self.draft["layout"][k],
                        &rules::SPEC["layout"][k],
                        if k.starts_with("paper") {
                            8.0..=60.
                        } else {
                            0.0..=10.
                        },
                        0.05,
                    )
                }
            }),
            _ => {
                for (k, v) in rules::SPEC["checks"].as_object().unwrap() {
                    toggle(ui, s(v), &mut self.draft["checks"], k, true)
                }
            }
        }
    }
}
impl App {
    pub fn open_settings(&mut self) {
        self.settings = Some(Settings {
            draft: self.cfg.clone(),
            tab: 0,
            component: 0,
            remember: self.history.remember,
        })
    }
    pub fn settings(&mut self, ctx: &egui::Context) -> Result<(), String> {
        let Some(st) = self.settings.as_mut() else {
            return Ok(());
        };
        let mut close = false;
        let mut save = false;
        let mut action = "";
        let modal = egui::Modal::new(egui::Id::new("settings")).show(ctx, |ui| {
            ui.set_width(610.);
            ui.heading("Cài đặt DocFormat");
            ui.horizontal(|ui| {
                for (i, label) in ["Chung", "Từng kiểu chữ", "Bố trí trang", "Kiểm tra lỗi"]
                    .iter()
                    .enumerate()
                {
                    ui.selectable_value(&mut st.tab, i, *label);
                }
            });
            ui.separator();
            let h = (ctx.content_rect().height() - 235.).clamp(195., 425.);
            egui::ScrollArea::vertical()
                .id_salt(st.tab)
                .max_height(h)
                .show(ui, |ui| {
                    ui.set_min_height(h);
                    ui.push_id((st.tab, st.component), |ui| st.fields(ui));
                });
            ui.separator();
            ui.horizontal(|ui| {
                for (k, label) in [
                    ("reset", "Khôi phục mặc định"),
                    ("import", "Nhập JSON"),
                    ("export", "Xuất JSON"),
                ] {
                    if ui.button(label).clicked() {
                        action = k
                    }
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    save = ui
                        .add(
                            egui::Button::new(RichText::new("Lưu cấu hình").color(Color32::WHITE))
                                .fill(BLUE),
                        )
                        .clicked();
                    close = ui.button("Hủy").clicked();
                });
            });
        });
        for k in ["components", "spacing", "layout"] {
            if let Some(obj) = st.draft[k].as_object_mut() {
                obj.retain(|_, v| {
                    if let Some(o) = v.as_object_mut() {
                        o.retain(|_, prop| !prop.is_null());
                        !o.is_empty()
                    } else {
                        !v.is_null()
                    }
                });
            }
        }
        match action {
            "reset" => st.draft = config::load(&self.dir, true)?,
            "import" => {
                if let Some(path) = FileDialog::new().add_filter("JSON", &["json"]).pick_file() {
                    st.draft = rules::parse(&fs::read_to_string(path).map_err(|e| e.to_string())?)?
                }
            }
            "export" => {
                if let Some(path) = FileDialog::new()
                    .set_file_name("config.json")
                    .add_filter("JSON", &["json"])
                    .save_file()
                {
                    files::replace(
                        &path,
                        &serde_json::to_vec_pretty(&st.draft).map_err(|e| e.to_string())?,
                    )
                    .map_err(|e| e.to_string())?
                }
            }
            _ => (),
        }
        if save {
            config::save(&self.dir, &st.draft)?;
            self.cfg = st.draft.clone();
            if st.remember != self.history.remember {
                self.history
                    .change(if st.remember { "enable" } else { "disable" }, None)?;
                self.history.save(&self.dir)?
            }
            if let Some(ed) = &mut self.ed {
                ed.scan(ctx, &self.cfg, true)?
            }
            close = true;
        }
        if close || modal.should_close() {
            self.settings = None
        }
        Ok(())
    }
}

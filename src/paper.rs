use super::*;
use docformat_engine::document::{Block, Paragraph};
use egui::{
    pos2,
    text::{CCursor, CCursorRange, LayoutJob},
    vec2, Align, FontFamily, FontId, Key, Modifiers, Rect, Sense, Stroke, TextEdit, TextFormat,
};
use std::{collections::HashMap, sync::Arc};

const FACES: &[(&str, &str, &str)] = &[
    ("Times New Roman", "times", "timesbd"),
    ("Arial", "arial", "arialbd"),
    ("Calibri", "calibri", "calibrib"),
    ("Cambria", "cambria.ttc", "cambriab"),
    ("Segoe UI", "segoeui", "segoeuib"),
    ("Tahoma", "tahoma", "tahomabd"),
    ("Verdana", "verdana", "verdanab"),
    ("Georgia", "georgia", "georgiab"),
    ("Courier New", "cour", "courbd"),
    ("Consolas", "consola", "consolab"),
    ("Trebuchet MS", "trebuc", "trebucbd"),
    ("Arial Black", "ariblk", "ariblk"),
    ("Garamond", "gara", "garabd"),
    ("Aptos", "aptos", "aptos-bold"),
    ("Roboto", "Roboto-Regular", "Roboto-Bold"),
    ("Open Sans", "OpenSans-Regular", "OpenSans-Bold"),
    ("Lato", "Lato-Regular", "Lato-Bold"),
    ("Montserrat", "Montserrat-Regular", "Montserrat-Bold"),
    ("Noto Sans", "NotoSans-Regular", "NotoSans-Bold"),
];
pub fn names() -> impl Iterator<Item = &'static str> {
    FACES.iter().map(|(n, _, _)| *n)
}
pub struct Fonts(HashMap<String, FontFamily>);
impl Fonts {
    pub fn install(ctx: &egui::Context) -> Self {
        let mut defs = egui::FontDefinitions::default();
        let root =
            PathBuf::from(std::env::var_os("WINDIR").unwrap_or_else(|| "C:\\Windows".into()))
                .join("Fonts");
        let mut map = HashMap::new();
        for &(name, normal, bold) in FACES {
            for (key, file) in [(name.to_owned(), normal), (format!("{name} Bold"), bold)] {
                let path = root.join(if file.ends_with(".ttc") {
                    file.to_owned()
                } else {
                    format!("{file}.ttf")
                });
                if let Ok(bytes) = fs::read(path) {
                    defs.font_data
                        .insert(key.clone(), Arc::new(egui::FontData::from_owned(bytes)));
                    let family = FontFamily::Name(key.clone().into());
                    let mut fallbacks = defs.families[&FontFamily::Proportional].clone();
                    fallbacks.insert(0, key.clone());
                    defs.families.insert(family.clone(), fallbacks);
                    map.insert(key, family);
                }
            }
        }
        if map.contains_key("Segoe UI") {
            defs.families
                .get_mut(&FontFamily::Proportional)
                .unwrap()
                .insert(0, "Segoe UI".into());
        }
        ctx.set_fonts(defs);
        Self(map)
    }
    fn format(&self, v: &V, z: f32) -> TextFormat {
        let name = s(&v["font"]);
        let key = if v["bold"] == true {
            format!("{name} Bold")
        } else {
            name.to_owned()
        };
        let family = self
            .0
            .get(&key)
            .or_else(|| self.0.get(name))
            .cloned()
            .unwrap_or(FontFamily::Proportional);
        let color = Color32::from_hex(s(&v["color"])).unwrap_or(Color32::BLACK);
        let size = number(&v["sizePt"], 13.).clamp(4., 144.) * (96. / 72.) * z;
        let line = Stroke::new(z.max(1.), color);
        TextFormat {
            font_id: FontId::new(size, family),
            color,
            italics: v["italic"] == true,
            underline: if v["underline"] == true {
                line
            } else {
                Stroke::NONE
            },
            strikethrough: if v["strike"] == true {
                line
            } else {
                Stroke::NONE
            },
            background: if v["highlight"] == true {
                Color32::LIGHT_YELLOW
            } else {
                Color32::TRANSPARENT
            },
            line_height: Some(size * 1.22 * number(&v["lineSpacing"], 1.).clamp(0.8, 3.)),
            ..Default::default()
        }
    }
    fn layout(&self, p: &Paragraph, text: &str, width: f32, z: f32) -> LayoutJob {
        let mut job = LayoutJob::default();
        job.wrap.max_width = width;
        job.justify = p.style["alignment"] == "Justify";
        let mut indent = number(&p.style["firstLineIndentCm"], 0.).clamp(0., 8.) * 37.8 * z;
        if text != p.text || p.runs.is_empty() {
            job.append(text, indent, self.format(&p.style, z))
        } else {
            for run in &p.runs {
                let t = s(&run["text"]);
                let upper;
                let t = if run["uppercase"] == true {
                    upper = t.to_uppercase();
                    if upper.chars().count() == t.chars().count() {
                        &upper
                    } else {
                        t
                    }
                } else {
                    t
                };
                job.append(t, indent, self.format(run, z));
                indent = 0.;
            }
        }
        job
    }
}
pub fn decode(bytes: &[u8]) -> Result<image::RgbaImage, String> {
    let mut r = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(15000);
    limits.max_image_height = Some(15000);
    limits.max_alloc = Some(160 * 1024 * 1024);
    r.limits(limits);
    r.decode()
        .map(|v| v.into_rgba8())
        .map_err(|e| e.to_string())
}
fn texture(ctx: &egui::Context, data: &[u8]) -> Option<egui::TextureHandle> {
    let pic = decode(data).ok()?;
    let pic = if pic.width().max(pic.height()) > 1600 {
        image::imageops::thumbnail(&pic, 1600, 1600)
    } else {
        pic
    };
    let size = [pic.width() as usize, pic.height() as usize];
    Some(ctx.load_texture(
        "DOCX",
        egui::ColorImage::from_rgba_unmultiplied(size, &pic),
        Default::default(),
    ))
}
enum Action {
    Type(usize, String),
    Split(bool),
    Join(usize),
    Jump(usize, usize),
}
struct Placement {
    index: usize,
    rect: Rect,
    images: Vec<(egui::TextureId, egui::Vec2)>,
}
#[derive(Default)]
struct Page {
    items: Vec<Placement>,
    cells: Vec<(Rect, bool)>,
    height: f32,
}
pub struct LayoutCache {
    zoom: f32,
    pixels_per_point: f32,
    width: f32,
    pages: Vec<Page>,
}

struct Paper<'a> {
    fonts: &'a Fonts,
    prefs: &'a Preferences,
    serial: u64,
    ctx: &'a egui::Context,
}
impl Paper<'_> {
    fn place(&self, ed: &mut Editor) -> (Vec<Page>, f32) {
        let z = self.prefs.zoom;
        let cm = z * 37.8;
        let l = &ed.doc.layout;
        let width = number(&l["pageWidthCm"], 21.).clamp(8., 60.) * cm;
        let height = number(&l["pageHeightCm"], 29.7).clamp(10., 75.) * cm;
        let margin = |k: &str| number(&l[k], 2.).clamp(0., 12.) * cm;
        let left = margin("marginLeftCm").min(width * 0.4);
        let top = margin("marginTopCm").min(height * 0.4);
        let bottom = margin("marginBottomCm").min(height * 0.4);
        let inner = width - left - margin("marginRightCm").min(width * 0.4);
        let mut pages = vec![Page::default()];
        let mut y = top;
        let mut force = false;
        for block in &ed.doc.blocks {
            let (cells, header, pad) = match block {
                Block::Text(i) => (vec![vec![*i]], false, 0.),
                Block::Row { cells, header } => (cells.clone(), *header, 5. * z),
            };
            let cell_w = inner / cells.len().max(1) as f32;
            let mut items = vec![];
            let mut h = 0f32;
            let mut before = force;
            force = false;
            for (col, cell) in cells.iter().enumerate() {
                let mut dy = pad;
                for &i in cell {
                    let p = &ed.doc.paragraphs[i];
                    let st = &p.style;
                    before |= st["pageBreakBefore"] == true;
                    force |= p.break_after;
                    dy += number(&st["beforePt"], 0.).clamp(0., 150.) * 1.333 * z;
                    let indent = (number(&st["indentLeftCm"], 0.).max(0.) * cm
                        + if p.label.is_empty() { 0. } else { 24. * z })
                    .min(0.6 * cell_w);
                    let w = (cell_w - pad * 2. - indent).max(8.);
                    let job = self.fonts.layout(p, &p.text, w, z);
                    let line = self.ctx.fonts_mut(|f| f.layout_job(job)).size();
                    let text_h = line.y.max(14. * z);
                    let mut images = vec![];
                    let mut extra = 0.;
                    for img in &p.images {
                        let handle = ed.images.entry(img.path.clone()).or_insert_with(|| {
                            ed.doc
                                .media(&img.path)
                                .and_then(|data| texture(self.ctx, data))
                        });
                        if let Some(tex) = handle {
                            let size = tex.size_vec2();
                            let ratio = if img.width_cm > 0. {
                                img.width_cm * cm / size.x
                            } else {
                                z
                            };
                            let size =
                                size * ratio.min(w / size.x).min((height - top - bottom) / size.y);
                            images.push((tex.id(), size));
                            extra += size.y + 5.;
                        }
                    }
                    let x = left + col as f32 * cell_w + pad + indent;
                    items.push(Placement {
                        index: i,
                        rect: Rect::from_min_size(pos2(x, dy), vec2(w, text_h)),
                        images,
                    });
                    dy += text_h
                        + extra
                        + number(&st["afterPt"], 0.).clamp(0., 150.) * 1.333 * z
                        + 2.;
                }
                h = h.max(dy + pad)
            }
            if (before || y + h > height - bottom) && y > top {
                pages.push(Page::default());
                y = top
            }
            let page = pages.last_mut().unwrap();
            if pad > 0. {
                for col in 0..cells.len() {
                    page.cells.push((
                        Rect::from_min_size(pos2(left + col as f32 * cell_w, y), vec2(cell_w, h)),
                        header,
                    ))
                }
            }
            for mut item in items {
                item.rect = item.rect.translate(vec2(0., y));
                page.items.push(item)
            }
            y += h;
            page.height = height.max(y + bottom);
        }
        (pages, width)
    }
    fn paragraph(
        &self,
        ui: &mut Ui,
        ed: &mut Editor,
        item: &Placement,
        origin: egui::Vec2,
        action: &mut Option<Action>,
    ) {
        let i = item.index;
        let p = &ed.doc.paragraphs[i];
        let r = item.rect.translate(origin);
        let z = self.prefs.zoom;
        let selected = i == ed.index;
        let jump = selected && ed.jump;
        if !ui.is_rect_visible(r.expand2(vec2(0., item.images.iter().map(|(_, s)| s.y + 5.).sum())))
            && !jump
        {
            return;
        }
        let align = match s(&p.style["alignment"]) {
            "Center" => Align::Center,
            "Right" => Align::Max,
            _ => Align::Min,
        };
        if jump {
            ui.scroll_to_rect(r, Some(Align::Center));
            ed.jump = false
        }
        if self.prefs.marks && ed.marks.contains(&i) {
            ui.painter().rect_filled(
                Rect::from_min_size(r.min - vec2(7., 0.), vec2(2.5, r.height())),
                1.,
                Color32::from_rgb(224, 144, 40),
            );
        }
        if !p.label.is_empty() {
            ui.painter().text(
                r.left_top() - vec2(10., 0.),
                egui::Align2::RIGHT_TOP,
                &p.label,
                FontId::proportional(16. * z),
                Color32::BLACK,
            );
        }
        if p.border {
            ui.painter()
                .line_segment([r.left_bottom(), r.right_bottom()], Stroke::new(1_f32, SUB));
        }
        let mut child = ui.new_child(
            egui::UiBuilder::new()
                .id_salt(("paragraph", self.serial, i))
                .max_rect(r),
        );
        child.spacing_mut().interact_size = vec2(0., 0.);
        if self.prefs.editing && p.writable {
            let id = egui::Id::new(("edit", self.serial, i));
            if jump {
                let mut state = egui::text_edit::TextEditState::default();
                state.cursor.set_char_range(Some(CCursorRange::two(
                    CCursor::new(ed.range.start),
                    CCursor::new(ed.range.end),
                )));
                state.store(self.ctx, id);
                self.ctx.memory_mut(|m| m.request_focus(id))
            }
            if self.ctx.memory(|m| m.has_focus(id)) && selected {
                let key = |m, k| self.ctx.input_mut(|v| v.consume_key(m, k));
                let len = p.text.chars().count();
                if key(Modifiers::COMMAND, Key::Enter) {
                    *action = Some(Action::Split(true))
                } else if key(Modifiers::NONE, Key::Enter) {
                    *action = Some(Action::Split(false))
                } else if ed.range == (0..0) && i > 0 {
                    if key(Modifiers::NONE, Key::Backspace) {
                        *action = Some(Action::Join(i - 1))
                    } else if key(Modifiers::NONE, Key::ArrowLeft)
                        || key(Modifiers::NONE, Key::ArrowUp)
                    {
                        *action = Some(Action::Jump(
                            i - 1,
                            ed.doc.paragraphs[i - 1].text.chars().count(),
                        ))
                    }
                }
                if ed.range == (len..len) && i + 1 < ed.doc.paragraphs.len() {
                    if key(Modifiers::NONE, Key::Delete) {
                        *action = Some(Action::Join(i))
                    } else if key(Modifiers::NONE, Key::ArrowRight)
                        || key(Modifiers::NONE, Key::ArrowDown)
                    {
                        *action = Some(Action::Jump(i + 1, 0))
                    }
                }
            }
            let mut buffer = p.text.clone();
            let mut render = |ui: &Ui, t: &dyn egui::TextBuffer, w: f32| {
                ui.fonts_mut(|f| f.layout_job(self.fonts.layout(p, t.as_str(), w, z)))
            };
            let out = TextEdit::multiline(&mut buffer)
                .id(id)
                .desired_rows(1)
                .desired_width(r.width())
                .frame(false)
                .margin(0)
                .horizontal_align(align)
                .layouter(&mut render)
                .show(&mut child);
            if !ed.jump && (out.response.has_focus() || out.response.changed()) {
                ed.index = i;
                if let Some(c) = out.cursor_range {
                    ed.range = c.as_sorted_char_range()
                }
                if out.response.changed() {
                    *action = Some(Action::Type(i, buffer))
                }
            }
        } else {
            let galley =
                child.fonts_mut(|f| f.layout_job(self.fonts.layout(p, &p.text, r.width(), z)));
            let x = align
                .align_size_within_range(galley.size().x, egui::Rangef::new(r.left(), r.right()))
                .min;
            child
                .painter()
                .galley(pos2(x, r.top()), galley, Color32::BLACK);
            if child
                .interact(r, child.id(), Sense::click())
                .on_hover_text(if p.writable {
                    "Xem tài liệu"
                } else {
                    "Đối tượng đặc biệt · Chỉ xem"
                })
                .clicked()
            {
                ed.index = i;
                ed.range = 0..0
            }
        }
        let mut y = r.bottom();
        for &(texture, size) in &item.images {
            let x = align
                .align_size_within_range(size.x, egui::Rangef::new(r.left(), r.right()))
                .min;
            ui.painter().image(
                texture,
                Rect::from_min_size(pos2(x, y), size),
                Rect::from_min_max(pos2(0., 0.), pos2(1., 1.)),
                Color32::WHITE,
            );
            y += size.y + 5.;
        }
    }
}
pub fn show(
    ctx: &egui::Context,
    ed: &mut Editor,
    prefs: &Preferences,
    fonts: &Fonts,
    serial: u64,
    cfg: &V,
) -> Result<(), String> {
    let paper = Paper {
        fonts,
        prefs,
        serial,
        ctx,
    };
    // Keep measured paragraph positions between keystrokes and while scrolling.
    let pixels_per_point = ctx.pixels_per_point();
    let layout = ed
        .layout
        .take()
        .filter(|c| c.zoom == prefs.zoom && c.pixels_per_point == pixels_per_point)
        .unwrap_or_else(|| {
            let (pages, width) = paper.place(ed);
            LayoutCache {
                zoom: prefs.zoom,
                pixels_per_point,
                width,
                pages,
            }
        });
    let (pages, width) = (&layout.pages, layout.width);
    ed.pages = pages.len();
    let skip = cfg["general"]["skipFirstPagesCount"].as_u64().unwrap_or(0) as usize;
    let first = pages
        .get(skip)
        .and_then(|p| p.items.first())
        .map_or(ed.doc.paragraphs.len(), |item| item.index);
    if ed.first != first {
        ed.first = first;
        ed.scan(ctx, cfg, true)?
    }
    let mut action = None;
    egui::CentralPanel::default()
        .frame(egui::Frame::new().fill(BG))
        .show(ctx, |ui| {
            egui::ScrollArea::both()
                .id_salt(("scroll", serial))
                .auto_shrink(false)
                .show(ui, |ui| {
                    let outer = (width + 40.).max(ui.available_width());
                    ui.set_min_width(outer);
                    ui.add_space(18.);
                    for (n, page) in pages.iter().enumerate() {
                        let (slot, _) = ui.allocate_exact_size(
                            vec2(outer, page.height.max(100.)),
                            Sense::hover(),
                        );
                        if !ed.jump && !ui.is_rect_visible(slot) {
                            ui.add_space(17.);
                            continue;
                        }
                        let rect =
                            Rect::from_center_size(slot.center(), vec2(width, slot.height()));
                        ui.painter().rect_filled(
                            rect.translate(vec2(0., 2.)).expand(1.),
                            1.,
                            Color32::from_black_alpha(22),
                        );
                        ui.painter().rect_filled(rect, 0., Color32::WHITE);
                        let offset = rect.min.to_vec2();
                        for (cell, head) in &page.cells {
                            let cell = cell.translate(offset);
                            if *head {
                                ui.painter().rect_filled(
                                    cell,
                                    0.,
                                    Color32::from_rgb(237, 244, 252),
                                );
                            }
                            ui.painter().rect_stroke(
                                cell,
                                0.,
                                Stroke::new(1_f32, Color32::from_gray(166)),
                                egui::StrokeKind::Middle,
                            );
                        }
                        for item in &page.items {
                            if ed.index == item.index {
                                ed.page = n + 1
                            }
                            paper.paragraph(ui, ed, item, offset, &mut action)
                        }
                        ui.add_space(17.);
                    }
                });
        });
    ed.layout = Some(layout);
    if let Some(action) = action {
        match action {
            Action::Type(i, text) => ed.type_text(i, &text)?,
            Action::Split(new_page) => ed.split(new_page)?,
            Action::Join(i) => {
                let pos = ed.change(|d| d.join(i))?;
                ed.goto(i, pos..pos)
            }
            Action::Jump(i, pos) => ed.goto(i, pos..pos),
        }
        ctx.request_repaint();
    }
    Ok(())
}

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod config;
mod editor;
mod files;
mod library;
mod paper;
mod settings;
mod ui;
use docformat_engine::{document::Document, rules};
use editor::Editor;
use eframe::egui::{self, Color32, RichText, Ui};
use library::{Documents, Preferences};
use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use serde_json::{json, Value as V};
use std::{
    fs,
    path::{Path, PathBuf},
};

const BLUE: Color32 = Color32::from_rgb(28, 79, 147);
const BG: Color32 = Color32::from_rgb(232, 237, 244);
const SUB: Color32 = Color32::from_rgb(87, 105, 132);
fn s(v: &V) -> &str {
    v.as_str().unwrap_or_default()
}
fn number(v: &V, default: f32) -> f32 {
    v.as_f64().map_or(default, |v| v as f32)
}
fn name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}
fn confirm(text: &str) -> bool {
    MessageDialog::new()
        .set_level(MessageLevel::Warning)
        .set_title("DocFormat")
        .set_description(text)
        .set_buttons(MessageButtons::YesNo)
        .show()
        == MessageDialogResult::Yes
}
fn error(text: &str) {
    MessageDialog::new()
        .set_level(MessageLevel::Error)
        .set_title("DocFormat")
        .set_description(text)
        .show();
}
#[derive(Default)]
struct Tools {
    tab: usize,
    outline: bool,
    filter: String,
    find: bool,
    needle: String,
    replacement: String,
    rows: u64,
    cols: u64,
    status: String,
    only_fixable: bool,
}
struct App {
    dir: PathBuf,
    cfg: V,
    prefs: Preferences,
    history: Documents,
    ed: Option<Editor>,
    tools: Tools,
    settings: Option<settings::Settings>,
    fonts: paper::Fonts,
    serial: u64,
}
impl App {
    fn new(cc: &eframe::CreationContext<'_>) -> Result<Self, String> {
        let ctx = &cc.egui_ctx;
        let fonts = paper::Fonts::install(ctx);
        let mut theme = egui::Visuals::light();
        theme.panel_fill = Color32::WHITE;
        theme.selection.bg_fill = Color32::from_rgb(174, 208, 252);
        theme.selection.stroke.color = BLUE;
        theme.widgets.inactive.bg_fill = Color32::from_rgb(239, 244, 251);
        theme.widgets.noninteractive.fg_stroke.color = Color32::from_rgb(33, 49, 73);
        ctx.set_visuals(theme);
        ctx.style_mut(|st| {
            st.spacing.interact_size.y = 26.;
            st.spacing.button_padding = egui::vec2(8., 4.);
            for key in [egui::TextStyle::Body, egui::TextStyle::Button] {
                st.text_styles.insert(key, egui::FontId::proportional(14.));
            }
        });
        let dir = config::config_dir()?;
        config::load(&dir, true)?;
        let cfg = config::load(&dir, false).unwrap_or_else(|e| {
            error(&format!(
                "Không đọc được config.json. Dùng mặc định cho phiên này.\n{e}"
            ));
            rules::defaults()
        });
        let mut prefs = Preferences::load(&dir);
        prefs.zoom = prefs.zoom.clamp(0.45, 2.0);
        let history = Documents::load(&dir).unwrap_or_else(|e| {
            error(&e);
            Documents::default()
        });
        let mut app = Self {
            dir,
            cfg,
            prefs,
            history,
            ed: None,
            settings: None,
            tools: Tools {
                rows: 3,
                cols: 3,
                ..Default::default()
            },
            fonts,
            serial: 0,
        };
        if let Some(file) = std::env::args_os().nth(1) {
            if let Err(e) = app.open(Some(file.into())) {
                error(&e)
            }
        }
        Ok(app)
    }
    fn can_leave(&self) -> bool {
        !self.ed.as_ref().is_some_and(Editor::dirty)
            || confirm("Tài liệu có thay đổi chưa lưu. Bỏ thay đổi và tiếp tục?")
    }
    fn open(&mut self, path: Option<PathBuf>) -> Result<(), String> {
        let doc = if let Some(path) = &path {
            if !path
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("docx"))
            {
                return Err("Chọn tài liệu Word có đuôi .docx.".into());
            }
            if fs::metadata(path).map_err(|e| e.to_string())?.len() > 100 * 1024 * 1024 {
                return Err("Tệp lớn hơn 100 MB.".into());
            }
            Document::open(&fs::read(path).map_err(|e| e.to_string())?)?
        } else {
            Document::blank()?
        };
        if !self.can_leave() {
            return Ok(());
        }
        self.serial += 1;
        self.ed = Some(Editor::new(doc, path.clone()));
        self.tools.tab = 0;
        self.tools.status.clear();
        self.tools.find = false;
        self.tools.filter.clear();
        if let Some(path) = path {
            self.history.record(path, false);
            self.history.save(&self.dir)?
        } else if let Some(ed) = &mut self.ed {
            self.prefs.editing = true;
            ed.jump = true
        }
        Ok(())
    }
    fn pick(&mut self) -> Result<(), String> {
        if let Some(path) = FileDialog::new().add_filter("Word", &["docx"]).pick_file() {
            self.open(Some(path))?
        }
        Ok(())
    }
    fn save(&mut self) -> Result<(), String> {
        let Some(ed) = &mut self.ed else {
            return Ok(());
        };
        let stem = Path::new(&ed.name)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy();
        let file = if ed.source.is_some() {
            format!("{stem}_fixed.docx")
        } else {
            ed.name.clone()
        };
        let mut dialog = FileDialog::new()
            .set_title("Lưu bản sao")
            .set_file_name(file)
            .add_filter("Word", &["docx"]);
        if let Some(dir) = ed.source.as_ref().and_then(|p| p.parent()) {
            dialog = dialog.set_directory(dir)
        }
        if let Some(mut path) = dialog.save_file() {
            if !path
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("docx"))
            {
                path.set_extension("docx");
            }
            if path.exists()
                && ed.source.as_ref().is_some_and(|original| {
                    path.canonicalize().ok() == original.canonicalize().ok()
                })
            {
                return Err("Hãy chọn tên khác để giữ nguyên tệp gốc.".into());
            }
            files::replace(&path, &ed.doc.save()?).map_err(|e| e.to_string())?;
            ed.saved();
            self.tools.status = format!("Đã lưu {}", name(&path));
            self.history.record(path, true);
            self.history.save(&self.dir)?;
        }
        Ok(())
    }
    fn keys(&mut self, ctx: &egui::Context) -> Result<(), String> {
        use egui::{Key, Modifiers};
        let ctrl = |key| ctx.input_mut(|i| i.consume_key(Modifiers::COMMAND, key));
        if ctrl(Key::O) {
            return self.pick();
        }
        if ctrl(Key::N) {
            return self.open(None);
        }
        if ctrl(Key::S) {
            return self.save();
        }
        if let Some(ed) = &mut self.ed {
            if ctrl(Key::F) || ctrl(Key::H) {
                self.tools.find = true;
                ctx.memory_mut(|m| m.request_focus(egui::Id::new("find")))
            }
            if self.tools.find && ctx.input(|i| i.key_pressed(Key::Escape)) {
                self.tools.find = false
            }
            if self.prefs.editing && !ctx.memory(|m| m.has_focus(egui::Id::new("find"))) {
                if ctrl(Key::Z) {
                    ed.undo(false)?
                }
                if ctrl(Key::Y) {
                    ed.undo(true)?
                }
                for (k, f) in [(Key::B, "bold"), (Key::I, "italic"), (Key::U, "underline")] {
                    if ctrl(k) {
                        ed.format(json!({f:ed.style()[f]!=true}))?
                    }
                }
            }
        }
        Ok(())
    }
    fn render(&mut self, ctx: &egui::Context) -> Result<(), String> {
        if ctx.input(|i| i.viewport().close_requested()) && !self.can_leave() {
            ctx.send_viewport_cmd(egui::ViewportCommand::CancelClose)
        }
        if self.settings.is_none() {
            if let Some(file) =
                ctx.input(|i| i.raw.dropped_files.first().and_then(|f| f.path.clone()))
            {
                self.open(Some(file))?
            }
            self.keys(ctx)?;
        }
        self.menu(ctx)?;
        if self.ed.is_some() {
            self.ribbon(ctx)?;
            self.status(ctx)?;
            if self.prefs.panel {
                self.panel(ctx)?
            }
            if let Some(ed) = &mut self.ed {
                if self.prefs.fit {
                    let width = number(&ed.doc.layout["pageWidthCm"], 21.).clamp(8., 60.) * 37.8;
                    let scale = ((ctx.available_rect().width() - 56.) / width).clamp(0.45, 1.);
                    if (self.prefs.zoom - scale).abs() > 0.001 {
                        self.prefs.zoom = scale;
                        ctx.request_repaint();
                    }
                }
                paper::show(ctx, ed, &self.prefs, &self.fonts, self.serial, &self.cfg)?;
                ed.scan(ctx, &self.cfg, false)?;
            }
        } else {
            self.welcome(ctx)?
        }
        self.settings(ctx)?;
        Ok(())
    }
}
impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, _: &mut eframe::Frame) {
        #[cfg(feature = "ui-test")]
        smoke(ctx);
        if let Err(e) = self.render(ctx) {
            error(&e);
            ctx.request_repaint()
        }
    }
    fn on_exit(&mut self) {
        if let Err(e) = self.prefs.save(&self.dir) {
            error(&e)
        }
    }
}
fn main() -> eframe::Result {
    let icon = image::load_from_memory_with_format(
        include_bytes!("../icons/app.ico"),
        image::ImageFormat::Ico,
    )
    .expect("app.ico")
    .into_rgba8();
    let viewport = egui::ViewportBuilder::default()
        .with_inner_size([1320., 844.])
        .with_min_inner_size([840., 545.])
        .with_icon(egui::IconData {
            width: icon.width(),
            height: icon.height(),
            rgba: icon.into_raw(),
        });
    eframe::run_native(
        "DocFormat",
        eframe::NativeOptions {
            viewport,
            ..Default::default()
        },
        Box::new(|cc| Ok(Box::new(App::new(cc)?))),
    )
}

#[cfg(feature = "ui-test")]
fn smoke(ctx: &egui::Context) {
    let Ok(path) = std::env::var("DOCFORMAT_CAPTURE") else {
        return;
    };
    let screenshot = ctx.input(|input| {
        input.events.iter().find_map(|event| match event {
            egui::Event::Screenshot { image, .. } => Some(image.clone()),
            _ => None,
        })
    });
    if let Some(image) = screenshot {
        let data: Vec<u8> = image.pixels.iter().flat_map(|p| p.to_array()).collect();
        image::save_buffer(
            &path,
            &data,
            image.width() as u32,
            image.height() as u32,
            image::ColorType::Rgba8,
        )
        .unwrap();
        ctx.send_viewport_cmd(egui::ViewportCommand::Close);
    }
    if ctx.cumulative_frame_nr() == 7 {
        ctx.send_viewport_cmd(egui::ViewportCommand::Screenshot(Default::default()));
    }
    ctx.request_repaint();
}

#[cfg(test)]
mod tests;

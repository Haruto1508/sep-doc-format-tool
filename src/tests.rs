use super::*;
use egui::{Event, Key, Modifiers};
fn frame(ctx: &egui::Context, app: &mut App, events: Vec<Event>) {
    let input = egui::RawInput {
        screen_rect: Some(egui::Rect::from_min_size(
            egui::Pos2::ZERO,
            egui::vec2(1280., 800.),
        )),
        events,
        ..Default::default()
    };
    let output = ctx.run(input, |ctx| app.render(ctx).unwrap());
    assert!(!output.shapes.is_empty());
}
fn key(key: Key, modifiers: Modifiers) -> Event {
    Event::Key {
        key,
        physical_key: None,
        pressed: true,
        repeat: false,
        modifiers,
    }
}
#[test]
fn native_input_toolbar_and_settings() {
    let ctx = egui::Context::default();
    let temp = tempfile::tempdir().unwrap();
    let mut app = App {
        dir: temp.path().to_owned(),
        cfg: rules::defaults(),
        history: Documents::default(),
        prefs: Preferences::default(),
        tools: Tools {
            rows: 2,
            cols: 3,
            ..Default::default()
        },
        ed: None,
        settings: None,
        fonts: paper::Fonts::install(&ctx),
        serial: 0,
    };
    frame(&ctx, &mut app, vec![]);
    app.open(None).unwrap();
    frame(&ctx, &mut app, vec![]);
    frame(&ctx, &mut app, vec![Event::Text("Báo cáo".to_owned())]);
    assert_eq!(app.ed.as_ref().unwrap().doc.paragraphs[0].text, "Báo cáo");
    frame(&ctx, &mut app, vec![key(Key::Enter, Modifiers::NONE)]);
    frame(&ctx, &mut app, vec![]);
    frame(&ctx, &mut app, vec![Event::Text("Nội dung".to_owned())]);
    let ed = app.ed.as_mut().unwrap();
    assert_eq!(ed.doc.paragraphs[1].text, "Nội dung");
    ed.find("Báo").unwrap();
    assert_eq!(ed.range, 0..3);
    frame(&ctx, &mut app, vec![]);
    frame(&ctx, &mut app, vec![key(Key::B, Modifiers::COMMAND)]);
    let ed = app.ed.as_mut().unwrap();
    assert_eq!(ed.doc.paragraphs[0].runs[0]["bold"], true);
    ed.undo(false).unwrap();
    assert_ne!(ed.doc.paragraphs[0].runs[0]["bold"], true);
    ed.undo(true).unwrap();
    let saved = Document::open(&ed.doc.save().unwrap()).unwrap();
    assert_eq!(saved.paragraphs[0].runs[0]["bold"], true);
    assert_eq!(saved.paragraphs[1].text, "Nội dung");
    for tab in 0..5 {
        app.tools.tab = tab;
        frame(&ctx, &mut app, vec![])
    }
    app.open_settings();
    for tab in 0..4 {
        app.settings.as_mut().unwrap().tab = tab;
        frame(&ctx, &mut app, vec![])
    }
}

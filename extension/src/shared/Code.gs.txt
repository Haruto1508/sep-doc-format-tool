/**
 * DocFormat Checker — Google Apps Script Companion & Extension Bridge
 *
 * Dùng được theo 2 cách:
 *   1) Chạy trực tiếp trong Google Docs: Extensions -> Apps Script -> dán mã này -> Save -> Reload Docs.
 *      Sẽ xuất hiện menu "DocFormat Checker" trên thanh công cụ Google Docs!
 *   2) Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone with Google account / Anyone)
 *      rồi dán URL Web App vào tab "Kết nối" của Extension Chrome/Edge để bấm Sửa trực tiếp từ Side Panel!
 */

function onOpen() {
  DocumentApp.getUi()
    .createMenu("DocFormat Checker")
    .addItem("Kiểm tra & Sửa nhanh toàn tài liệu", "runQuickFixAllFromMenu")
    .addItem("Sửa gạch dài AI (— -> -)", "fixAllEmDashesMenu")
    .addItem("Chuẩn hóa khổ giấy A4 & lề 3-2-2-2 cm", "fixPageLayoutMenu")
    .addToUi();
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents || "{}");
    var docId = payload.docId;
    if (!docId) {
      return jsonResponse({ ok: false, error: "Thiếu docId trong yêu cầu." });
    }
    var doc = DocumentApp.openById(docId);
    var actions = payload.actions || [];
    var applied = applyActionsToGoogleDoc(doc, actions);
    doc.saveAndClose();
    return jsonResponse({ ok: true, applied: applied });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

var NAMED_TO_GAS_HEADING = {
  TITLE: DocumentApp.ParagraphHeading.TITLE,
  SUBTITLE: DocumentApp.ParagraphHeading.SUBTITLE,
  HEADING_1: DocumentApp.ParagraphHeading.HEADING1,
  HEADING_2: DocumentApp.ParagraphHeading.HEADING2,
  HEADING_3: DocumentApp.ParagraphHeading.HEADING3,
  HEADING_4: DocumentApp.ParagraphHeading.HEADING4,
  HEADING_5: DocumentApp.ParagraphHeading.HEADING5,
  HEADING_6: DocumentApp.ParagraphHeading.HEADING6,
  NORMAL_TEXT: DocumentApp.ParagraphHeading.NORMAL
};

var ALIGN_TO_GAS = {
  Left: DocumentApp.HorizontalAlignment.LEFT,
  Center: DocumentApp.HorizontalAlignment.CENTER,
  Right: DocumentApp.HorizontalAlignment.RIGHT,
  Justify: DocumentApp.HorizontalAlignment.JUSTIFY
};

var CM_TO_PT = 28.3464567;

function collectAllParagraphs(body) {
  var list = [];
  var n = body.getNumChildren();
  for (var i = 0; i < n; i++) {
    var child = body.getChild(i);
    var type = child.getType();
    if (type === DocumentApp.ElementType.PARAGRAPH) {
      list.push(child.asParagraph());
    } else if (type === DocumentApp.ElementType.LIST_ITEM) {
      list.push(child.asListItem());
    } else if (type === DocumentApp.ElementType.TABLE) {
      var tbl = child.asTable();
      for (var r = 0; r < tbl.getNumRows(); r++) {
        var row = tbl.getRow(r);
        for (var c = 0; c < row.getNumCells(); c++) {
          var cell = row.getCell(c);
          for (var k = 0; k < cell.getNumChildren(); k++) {
            var cc = cell.getChild(k);
            if (cc.getType() === DocumentApp.ElementType.PARAGRAPH) {
              list.push(cc.asParagraph());
            } else if (cc.getType() === DocumentApp.ElementType.LIST_ITEM) {
              list.push(cc.asListItem());
            }
          }
        }
      }
    }
  }
  return list;
}

function findTargetParagraph(paragraphs, action) {
  if (typeof action.paragraphIndex === "number" && paragraphs[action.paragraphIndex]) {
    var candidate = paragraphs[action.paragraphIndex];
    if (!action.matchText || candidate.getText().trim() === action.matchText.trim()) {
      return candidate;
    }
  }
  if (action.matchText) {
    var needle = action.matchText.trim();
    for (var i = 0; i < paragraphs.length; i++) {
      if (paragraphs[i].getText().trim() === needle) {
        return paragraphs[i];
      }
    }
  }
  return null;
}

function applyActionsToGoogleDoc(doc, actions) {
  var body = doc.getBody();
  var paragraphs = collectAllParagraphs(body);
  var count = 0;

  for (var i = 0; i < actions.length; i++) {
    var act = actions[i];
    if (act.type === "updatePageLayout") {
      if (act.paperWidthCm && act.paperHeightCm) {
        body.setPageWidth(act.paperWidthCm * CM_TO_PT);
        body.setPageHeight(act.paperHeightCm * CM_TO_PT);
      }
      if (typeof act.marginLeftCm === "number") body.setMarginLeft(act.marginLeftCm * CM_TO_PT);
      if (typeof act.marginRightCm === "number") body.setMarginRight(act.marginRightCm * CM_TO_PT);
      if (typeof act.marginTopCm === "number") body.setMarginTop(act.marginTopCm * CM_TO_PT);
      if (typeof act.marginBottomCm === "number") body.setMarginBottom(act.marginBottomCm * CM_TO_PT);
      count++;
      continue;
    }

    var p = findTargetParagraph(paragraphs, act);
    if (!p) continue;

    if (act.type === "updateParagraphStyle") {
      if (act.namedStyleType && NAMED_TO_GAS_HEADING[act.namedStyleType] && p.setHeading) {
        p.setHeading(NAMED_TO_GAS_HEADING[act.namedStyleType]);
      }
      if (act.alignment && ALIGN_TO_GAS[act.alignment]) {
        p.setAlignment(ALIGN_TO_GAS[act.alignment]);
      }
      if (typeof act.lineSpacing === "number") {
        p.setLineSpacing(act.lineSpacing);
      }
      if (typeof act.beforePt === "number") {
        p.setSpacingBefore(act.beforePt);
      }
      if (typeof act.afterPt === "number") {
        p.setSpacingAfter(act.afterPt);
      }
      if (typeof act.indentLeftCm === "number") {
        p.setIndentStart(act.indentLeftCm * CM_TO_PT);
      }
      if (typeof act.firstLineIndentCm === "number") {
        p.setIndentFirstLine(act.firstLineIndentCm * CM_TO_PT);
      }
      if (typeof act.hangingIndentCm === "number") {
        p.setIndentFirstLine(-act.hangingIndentCm * CM_TO_PT);
      }
      count++;
    } else if (act.type === "updateTextStyle") {
      var textEl = p.editAsText();
      if (textEl.getText().length > 0) {
        if (act.font) textEl.setFontFamily(act.font);
        if (typeof act.sizePt === "number") textEl.setFontSize(act.sizePt);
        if (typeof act.bold === "boolean") textEl.setBold(act.bold);
        if (typeof act.italic === "boolean") textEl.setItalic(act.italic);
        if (typeof act.underline === "boolean") textEl.setUnderline(act.underline);
        if (act.color) textEl.setForegroundColor(act.color);
        count++;
      }
    } else if (act.type === "replaceText") {
      var tEl = p.editAsText();
      var txt = tEl.getText();
      var nextTxt = txt;
      if (act.find !== undefined && act.replace !== undefined) {
        nextTxt = nextTxt.split(act.find).join(act.replace);
      }
      if (act.uppercaseText) {
        nextTxt = nextTxt.toUpperCase();
      }
      if (nextTxt !== txt) {
        tEl.setText(nextTxt);
        count++;
      }
    }
  }
  return count;
}

function fixAllEmDashesMenu() {
  var doc = DocumentApp.getActiveDocument();
  doc.getBody().replaceText("\\s*—\\s*", " - ");
  DocumentApp.getUi().alert('Đã thay thế toàn bộ dấu gạch dài AI ("—") bằng dấu trừ "-".');
}

function fixPageLayoutMenu() {
  var doc = DocumentApp.getActiveDocument();
  var body = doc.getBody();
  body.setPageWidth(21.0 * CM_TO_PT);
  body.setPageHeight(29.7 * CM_TO_PT);
  body.setMarginLeft(3.0 * CM_TO_PT);
  body.setMarginRight(2.0 * CM_TO_PT);
  body.setMarginTop(2.0 * CM_TO_PT);
  body.setMarginBottom(2.0 * CM_TO_PT);
  DocumentApp.getUi().alert("Đã chuẩn hóa khổ giấy A4 (21x29.7cm) và lề Trái 3cm, Phải/Trên/Dưới 2cm.");
}

function runQuickFixAllFromMenu() {
  var doc = DocumentApp.getActiveDocument();
  var body = doc.getBody();
  body.replaceText("\\s*—\\s*", " - ");
  body.setPageWidth(21.0 * CM_TO_PT);
  body.setPageHeight(29.7 * CM_TO_PT);
  body.setMarginLeft(3.0 * CM_TO_PT);
  body.setMarginRight(2.0 * CM_TO_PT);
  body.setMarginTop(2.0 * CM_TO_PT);
  body.setMarginBottom(2.0 * CM_TO_PT);

  var paras = collectAllParagraphs(body);
  for (var i = 0; i < paras.length; i++) {
    var p = paras[i];
    if (p.getNumChildren() > 0 && p.getText().trim() === "") {
      for (var c = 0; c < p.getNumChildren(); c++) {
        if (p.getChild(c).getType() === DocumentApp.ElementType.INLINE_IMAGE && p.setHeading) {
          p.setHeading(DocumentApp.ParagraphHeading.NORMAL);
          p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
        }
      }
    }
  }
  DocumentApp.getUi().alert("Đã sửa nhanh: gạch dài AI (—), ảnh bị gán Heading và bố cục trang A4. Dùng Extension Chrome/Edge để kiểm tra chi tiết toàn bộ 47 quy chuẩn.");
}

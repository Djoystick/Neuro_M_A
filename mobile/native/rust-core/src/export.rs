use std::io::{Cursor, Write};

use base64::Engine;
use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::pdf::render_pdf;

pub const MAX_EXPORT_TEXT_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPayload {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub client: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub text: String,
    #[serde(default, alias = "full_text")]
    pub full_text: Option<String>,
    #[serde(default, alias = "manual_checks")]
    pub manual_checks: Vec<String>,
    #[serde(default)]
    pub html: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document: Option<serde_json::Value>,
}

impl ExportPayload {
    pub fn body_text(&self) -> String {
        if let Some(full) = &self.full_text {
            if !full.trim().is_empty() {
                return full.clone();
            }
        }
        self.text.clone()
    }

    pub fn display_title(&self) -> String {
        let title = self.title.trim();
        if title.is_empty() {
            "Отчёт".to_string()
        } else {
            title.to_string()
        }
    }

    pub fn meta_line(&self) -> String {
        let mut parts: Vec<String> = Vec::new();
        if let Some(client) = self.client.as_deref() {
            let client = client.trim();
            if !client.is_empty() {
                parts.push(client.to_string());
            }
        }
        if let Some(kind) = self.kind.as_deref() {
            let kind = kind.trim();
            if !kind.is_empty() {
                parts.push(kind.to_string());
            }
        }
        if let Some(created) = self.created_at.as_deref() {
            let created = created.trim();
            if !created.is_empty() {
                parts.push(created.to_string());
            }
        }
        parts.join(" · ")
    }
}

#[derive(Debug, Clone)]
pub enum ReportLine {
    Heading { level: u8, text: String },
    Bullet(String),
    Numbered { number: String, text: String },
    Paragraph(String),
    Table(Vec<Vec<String>>),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    format: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    mime: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    file_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bytes: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<ExportError>,
}

#[derive(Debug, Serialize)]
struct ExportError {
    code: String,
    message: String,
}

impl ExportError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

/// Generates a report file in one of HTML/PDF/DOCX/XLSX/JSON and returns
/// a JSON response with base64-encoded bytes, MIME type and file name.
pub fn export_report(format: String, payload_json: String) -> String {
    let response = match export_report_inner(&format, &payload_json) {
        Ok((bytes, mime, file_name)) => ExportResponse {
            ok: true,
            format: Some(format.trim().to_ascii_lowercase()),
            mime: Some(mime.to_string()),
            file_name: Some(file_name),
            base64: Some(base64::engine::general_purpose::STANDARD.encode(&bytes)),
            bytes: Some(bytes.len()),
            error: None,
        },
        Err(error) => ExportResponse {
            ok: false,
            format: None,
            mime: None,
            file_name: None,
            base64: None,
            bytes: None,
            error: Some(error),
        },
    };
    serde_json::to_string(&response).unwrap_or_else(|_| {
        "{\"ok\":false,\"error\":{\"code\":\"internal\",\"message\":\"Не удалось сформировать файл\"}}"
            .to_string()
    })
}

fn export_report_inner(
    format: &str,
    payload_json: &str,
) -> Result<(Vec<u8>, &'static str, String), ExportError> {
    if payload_json.len() > 32 * 1024 * 1024 {
        return Err(ExportError::new(
            "payload_too_large",
            "Данные отчёта слишком большие для экспорта.",
        ));
    }
    let payload: ExportPayload = serde_json::from_str(payload_json)
        .map_err(|_| ExportError::new("invalid_payload", "Не удалось прочитать данные отчёта."))?;
    if payload.text.len() + payload.full_text.as_deref().unwrap_or("").len()
        + payload.html.as_deref().unwrap_or("").len()
        > MAX_EXPORT_TEXT_BYTES
    {
        return Err(ExportError::new(
            "payload_too_large",
            "Текст отчёта слишком большой для экспорта.",
        ));
    }
    let normalized = format.trim().to_ascii_lowercase();
    let slug = file_slug(&payload.display_title());
    let (bytes, mime, ext) = match normalized.as_str() {
        "html" => (
            render_html(&payload),
            "text/html",
            "html",
        ),
        "pdf" => (
            render_pdf(&payload).map_err(|message| ExportError::new("pdf_failed", message))?,
            "application/pdf",
            "pdf",
        ),
        "docx" => (
            render_docx(&payload)?,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "docx",
        ),
        "xlsx" => (
            render_xlsx(&payload)?,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "xlsx",
        ),
        "json" => (
            serde_json::to_vec_pretty(&payload).map_err(|_| {
                ExportError::new("json_failed", "Не удалось сформировать JSON отчёта.")
            })?,
            "application/json",
            "json",
        ),
        _ => {
            return Err(ExportError::new(
                "unsupported_format",
                "Поддерживаются форматы HTML, PDF, DOCX, XLSX и JSON.",
            ))
        }
    };
    Ok((bytes, mime, format!("{slug}.{ext}")))
}

pub fn report_lines(text: &str) -> Vec<ReportLine> {
    let raw_lines: Vec<&str> = text.lines().collect();
    let mut result: Vec<ReportLine> = Vec::new();
    let mut index = 0usize;
    while index < raw_lines.len() {
        let line = raw_lines[index].trim();
        if line.is_empty() {
            index += 1;
            continue;
        }
        if is_table_line(line) {
            let mut block: Vec<&str> = Vec::new();
            while index < raw_lines.len() && is_table_line(raw_lines[index].trim()) {
                block.push(raw_lines[index].trim());
                index += 1;
            }
            let mut rows: Vec<Vec<String>> = Vec::new();
            for raw in block {
                let cells = parse_table_row(raw);
                if cells.is_empty() || is_table_separator(&cells) {
                    continue;
                }
                rows.push(cells);
            }
            if !rows.is_empty() {
                result.push(ReportLine::Table(rows));
            }
            continue;
        }
        index += 1;
        if is_horizontal_rule(line) {
            continue;
        }
        if let Some((level, text)) = parse_heading(line) {
            let clean = clean_inline(&text);
            if !clean.is_empty() {
                result.push(ReportLine::Heading {
                    level,
                    text: clean,
                });
            }
            continue;
        }
        if let Some(text) = parse_bullet(line) {
            let clean = clean_inline(&text);
            if !clean.is_empty() {
                result.push(ReportLine::Bullet(clean));
            }
            continue;
        }
        if let Some((number, text)) = parse_numbered(line) {
            let clean = clean_inline(&text);
            if !clean.is_empty() {
                result.push(ReportLine::Numbered {
                    number,
                    text: clean,
                });
            }
            continue;
        }
        let clean = clean_inline(line);
        if !clean.is_empty() {
            result.push(ReportLine::Paragraph(clean));
        }
    }
    result
}

fn is_table_line(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed.starts_with('|') && trimmed.ends_with('|') && trimmed.matches('|').count() >= 2
}

fn parse_table_row(line: &str) -> Vec<String> {
    let trimmed = line.trim().trim_matches('|');
    trimmed
        .split('|')
        .map(|cell| clean_inline(cell.trim()))
        .collect()
}

fn is_table_separator(cells: &[String]) -> bool {
    !cells.is_empty()
        && cells.iter().all(|cell| {
            let clean = cell.trim();
            !clean.is_empty() && clean.chars().all(|ch| ch == '-' || ch == ':' || ch == ' ')
        })
}

fn is_horizontal_rule(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed.len() >= 3
        && trimmed
            .chars()
            .all(|ch| ch == '-' || ch == '_' || ch == '*' || ch == ' ')
}

fn parse_heading(line: &str) -> Option<(u8, String)> {
    let hashes = line.chars().take_while(|ch| *ch == '#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let rest = line[hashes..].trim();
    if rest.is_empty() {
        return None;
    }
    Some((hashes.min(3) as u8, rest.to_string()))
}

fn parse_bullet(line: &str) -> Option<String> {
    for prefix in ["- ", "* ", "• ", "· "] {
        if let Some(rest) = line.strip_prefix(prefix) {
            if !rest.trim().is_empty() {
                return Some(rest.trim().to_string());
            }
        }
    }
    None
}

fn parse_numbered(line: &str) -> Option<(String, String)> {
    let digits = line.chars().take_while(|ch| ch.is_ascii_digit()).count();
    if digits == 0 || digits > 3 {
        return None;
    }
    let rest = &line[digits..];
    let after = rest.strip_prefix(". ").or_else(|| rest.strip_prefix(") "))?;
    if after.trim().is_empty() {
        return None;
    }
    Some((line[..digits].to_string(), after.trim().to_string()))
}

pub fn clean_inline(text: &str) -> String {
    let mut value = text.replace("**", "").replace("__", "").replace('`', "");
    while let Some(start) = value.find('[') {
        let Some(rel_end) = value[start + 1..].find("](") else {
            break;
        };
        let label_end = start + 1 + rel_end;
        let Some(rel_close) = value[label_end + 2..].find(')') else {
            break;
        };
        let url_end = label_end + 2 + rel_close;
        let label = value[start + 1..label_end].to_string();
        let url = value[label_end + 2..url_end].to_string();
        let replacement = if label.trim().is_empty() {
            url
        } else if url.trim().is_empty() || url == label {
            label
        } else {
            format!("{label} ({url})")
        };
        value.replace_range(start..=url_end, &replacement);
    }
    value
        .replace("<br>", " ")
        .replace("<br/>", " ")
        .replace("<br />", " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn xml_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 16);
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            '\t' | '\n' | '\r' => out.push(' '),
            c if (c as u32) < 0x20 => {}
            c => out.push(c),
        }
    }
    out
}

pub fn html_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 16);
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

fn transliterate(ch: char) -> Option<&'static str> {
    match ch {
        'а' => Some("a"),
        'б' => Some("b"),
        'в' => Some("v"),
        'г' => Some("g"),
        'д' => Some("d"),
        'е' | 'ё' => Some("e"),
        'ж' => Some("zh"),
        'з' => Some("z"),
        'и' => Some("i"),
        'й' => Some("y"),
        'к' => Some("k"),
        'л' => Some("l"),
        'м' => Some("m"),
        'н' => Some("n"),
        'о' => Some("o"),
        'п' => Some("p"),
        'р' => Some("r"),
        'с' => Some("s"),
        'т' => Some("t"),
        'у' => Some("u"),
        'ф' => Some("f"),
        'х' => Some("h"),
        'ц' => Some("c"),
        'ч' => Some("ch"),
        'ш' => Some("sh"),
        'щ' => Some("sch"),
        'ъ' | 'ь' => Some(""),
        'ы' => Some("y"),
        'э' => Some("e"),
        'ю' => Some("yu"),
        'я' => Some("ya"),
        _ => None,
    }
}

fn file_slug(title: &str) -> String {
    let mut slug = String::new();
    let mut pending_dash = false;
    for ch in title.chars().flat_map(|ch| ch.to_lowercase()) {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            if pending_dash && !slug.is_empty() {
                slug.push('-');
            }
            pending_dash = false;
            slug.push(ch);
        } else if let Some(mapped) = transliterate(ch) {
            if !mapped.is_empty() {
                if pending_dash && !slug.is_empty() {
                    slug.push('-');
                }
                pending_dash = false;
                slug.push_str(mapped);
            }
        } else if !slug.is_empty() {
            pending_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "report".to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}

fn render_html(payload: &ExportPayload) -> Vec<u8> {
    if let Some(html) = &payload.html {
        if !html.trim().is_empty() {
            return html.as_bytes().to_vec();
        }
    }
    let title = payload.display_title();
    let meta = payload.meta_line();
    let mut body = String::new();
    for line in report_lines(&payload.body_text()) {
        match line {
            ReportLine::Heading { level, text } => {
                body.push_str(&format!("<h{level}>{}</h{level}>\n", html_escape(&text)));
            }
            ReportLine::Bullet(text) => {
                body.push_str(&format!("<ul><li>{}</li></ul>\n", html_escape(&text)));
            }
            ReportLine::Numbered { number, text } => {
                body.push_str(&format!(
                    "<p><strong>{number}.</strong> {}</p>\n",
                    html_escape(&text)
                ));
            }
            ReportLine::Paragraph(text) => {
                body.push_str(&format!("<p>{}</p>\n", html_escape(&text)));
            }
            ReportLine::Table(rows) => {
                body.push_str("<table>\n");
                for (row_index, row) in rows.iter().enumerate() {
                    body.push_str("<tr>");
                    for cell in row {
                        let tag = if row_index == 0 { "th" } else { "td" };
                        body.push_str(&format!("<{tag}>{}</{tag}>", html_escape(cell)));
                    }
                    body.push_str("</tr>\n");
                }
                body.push_str("</table>\n");
            }
        }
    }
    if !payload.manual_checks.is_empty() {
        body.push_str("<h2>Что проверить вручную</h2>\n<ul class=\"checks\">\n");
        for check in &payload.manual_checks {
            if !check.trim().is_empty() {
                body.push_str(&format!("<li>☐ {}</li>\n", html_escape(check.trim())));
            }
        }
        body.push_str("</ul>\n");
    }
    let meta_html = if meta.is_empty() {
        String::new()
    } else {
        format!("<div class=\"meta\">{}</div>", html_escape(&meta))
    };
    format!(
        "<!doctype html><html lang=\"ru\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>{}</title><style>body{{margin:0;background:#f4f1ea;color:#1c1917;font:16px/1.6 system-ui,-apple-system,sans-serif}}main{{max-width:820px;margin:0 auto;padding:32px 22px 48px}}h1,h2,h3{{line-height:1.25;color:#0f0d0c}}.meta{{font:12px/1.5 ui-monospace,monospace;letter-spacing:.04em;text-transform:uppercase;color:#78716c;margin-bottom:28px}}p,li{{margin:0 0 12px}}table{{width:100%;border-collapse:collapse;margin:16px 0}}th,td{{border:1px solid #d6d0c4;padding:8px 10px;text-align:left;vertical-align:top}}th{{background:#ede8dc}}ul{{padding-left:22px}}.checks{{list-style:none;padding-left:0}}.checks li{{padding:8px 12px;background:#fffdf8;border:1px solid #e5dfd2;border-radius:8px}}</style></head><body><main><h1>{}</h1>{}<article>{}</article></main></body></html>",
        html_escape(&title),
        html_escape(&title),
        meta_html,
        body
    )
        .into_bytes()
}

fn build_zip(entries: &[(&str, Vec<u8>)]) -> Result<Vec<u8>, ExportError> {
    let cursor = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(cursor);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (name, data) in entries {
        writer
            .start_file(*name, options)
            .map_err(|_| ExportError::new("zip_failed", "Не удалось собрать файл."))?;
        writer
            .write_all(data)
            .map_err(|_| ExportError::new("zip_failed", "Не удалось собрать файл."))?;
    }
    let cursor = writer
        .finish()
        .map_err(|_| ExportError::new("zip_failed", "Не удалось собрать файл."))?;
    Ok(cursor.into_inner())
}

fn render_docx(payload: &ExportPayload) -> Result<Vec<u8>, ExportError> {
    let mut body = String::new();
    docx_paragraph(&mut body, &payload.display_title(), 20, true, "111111", 0, 80);
    let meta = payload.meta_line();
    if !meta.is_empty() {
        docx_paragraph(&mut body, &meta, 9, false, "666666", 0, 180);
    }
    for line in report_lines(&payload.body_text()) {
        match line {
            ReportLine::Heading { level, text } => {
                let size = match level {
                    1 => 14,
                    2 => 12,
                    _ => 11,
                };
                docx_paragraph(&mut body, &text, size, true, "1c1917", 0, 80);
            }
            ReportLine::Bullet(text) => {
                docx_paragraph(&mut body, &format!("• {text}"), 10, false, "1c1917", 360, 40);
            }
            ReportLine::Numbered { number, text } => {
                docx_paragraph(
                    &mut body,
                    &format!("{number}. {text}"),
                    10,
                    false,
                    "1c1917",
                    360,
                    40,
                );
            }
            ReportLine::Paragraph(text) => {
                docx_paragraph(&mut body, &text, 10, false, "1c1917", 0, 80);
            }
            ReportLine::Table(rows) => {
                docx_table(&mut body, &rows);
                docx_paragraph(&mut body, "", 6, false, "1c1917", 0, 40);
            }
        }
    }
    let checks: Vec<&str> = payload
        .manual_checks
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
        .collect();
    if !checks.is_empty() {
        docx_paragraph(&mut body, "Что проверить вручную", 13, true, "1c1917", 0, 100);
        for check in checks {
            docx_paragraph(&mut body, &format!("☐ {check}"), 10, false, "1c1917", 280, 60);
        }
    }
    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{body}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"1134\" w:bottom=\"1134\" w:left=\"1134\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>"
    );
    let content_types = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>";
    let rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>";
    build_zip(&[
        ("[Content_Types].xml", content_types.as_bytes().to_vec()),
        ("_rels/.rels", rels.as_bytes().to_vec()),
        ("word/document.xml", document.into_bytes()),
    ])
}

fn docx_ppr(indent: i32, space_after: i32) -> String {
    let ind = if indent > 0 {
        format!("<w:ind w:left=\"{indent}\" w:hanging=\"240\"/>")
    } else {
        String::new()
    };
    format!(
        "<w:pPr><w:spacing w:before=\"0\" w:after=\"{space_after}\" w:line=\"276\" w:lineRule=\"auto\"/>{ind}</w:pPr>"
    )
}

fn docx_run(text: &str, size: u32, bold: bool, color: &str) -> String {
    let bold_xml = if bold { "<w:b/><w:bCs/>" } else { "" };
    let half_points = size * 2;
    format!(
        "<w:r><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\" w:cs=\"Calibri\"/>{bold_xml}<w:color w:val=\"{color}\"/><w:sz w:val=\"{half_points}\"/><w:szCs w:val=\"{half_points}\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r>",
        xml_escape(text)
    )
}

fn docx_paragraph(
    out: &mut String,
    text: &str,
    size: u32,
    bold: bool,
    color: &str,
    indent: i32,
    space_after: i32,
) {
    out.push_str("<w:p>");
    out.push_str(&docx_ppr(indent, space_after));
    if !text.is_empty() {
        out.push_str(&docx_run(text, size, bold, color));
    }
    out.push_str("</w:p>");
}

fn docx_table(out: &mut String, rows: &[Vec<String>]) {
    if rows.is_empty() {
        return;
    }
    out.push_str("<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"c8c1b4\"/><w:left w:val=\"single\" w:sz=\"4\" w:color=\"c8c1b4\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"c8c1b4\"/><w:right w:val=\"single\" w:sz=\"4\" w:color=\"c8c1b4\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"c8c1b4\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:color=\"c8c1b4\"/></w:tblBorders></w:tblPr>");
    for (row_index, row) in rows.iter().take(400).enumerate() {
        out.push_str("<w:tr>");
        for cell in row.iter().take(40) {
            out.push_str("<w:tc><w:tcPr><w:tcW w:w=\"0\" w:type=\"auto\"/></w:tcPr><w:p>");
            out.push_str(&docx_ppr(0, 30));
            if row_index == 0 {
                out.push_str(&docx_run(cell, 9, true, "1c1917"));
            } else {
                out.push_str(&docx_run(cell, 9, false, "1c1917"));
            }
            out.push_str("</w:p></w:tc>");
        }
        out.push_str("</w:tr>");
    }
    out.push_str("</w:tbl>");
}

fn column_name(mut index: usize) -> String {
    let mut result = String::new();
    loop {
        let remainder = index % 26;
        result.insert(0, (b'A' + remainder as u8) as char);
        if index < 26 {
            break;
        }
        index = index / 26 - 1;
    }
    result
}

fn xlsx_sheet_xml(rows: &[Vec<String>]) -> Vec<u8> {
    let mut xml = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData>",
    );
    for (row_index, row) in rows.iter().enumerate() {
        let row_number = row_index + 1;
        xml.push_str(&format!("<row r=\"{row_number}\">"));
        for (col_index, cell) in row.iter().enumerate() {
            let reference = format!("{}{}", column_name(col_index), row_number);
            let style = if row_index == 0 { " s=\"1\"" } else { "" };
            let value: String = cell.chars().take(32_767).collect();
            xml.push_str(&format!(
                "<c r=\"{reference}\"{style} t=\"inlineStr\"><is><t xml:space=\"preserve\">{}</t></is></c>",
                xml_escape(&value)
            ));
        }
        xml.push_str("</row>");
    }
    xml.push_str("</sheetData></worksheet>");
    xml.into_bytes()
}

fn render_xlsx(payload: &ExportPayload) -> Result<Vec<u8>, ExportError> {
    let lines = report_lines(&payload.body_text());
    let mut report_rows: Vec<Vec<String>> = Vec::new();
    report_rows.push(vec!["Отчёт".to_string(), payload.display_title()]);
    if let Some(client) = payload.client.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        report_rows.push(vec!["Клиент".to_string(), client.to_string()]);
    }
    if let Some(kind) = payload.kind.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        report_rows.push(vec!["Сотрудник".to_string(), kind.to_string()]);
    }
    if let Some(created) = payload
        .created_at
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        report_rows.push(vec!["Дата".to_string(), created.to_string()]);
    }
    report_rows.push(vec!["".to_string(), "".to_string()]);
    report_rows.push(vec!["№".to_string(), "Текст отчёта".to_string()]);
    let mut body_number = 0usize;
    let mut tables: Vec<Vec<Vec<String>>> = Vec::new();
    for line in &lines {
        match line {
            ReportLine::Heading { text, .. }
            | ReportLine::Bullet(text)
            | ReportLine::Paragraph(text) => {
                body_number += 1;
                report_rows.push(vec![body_number.to_string(), text.clone()]);
            }
            ReportLine::Numbered { number, text } => {
                body_number += 1;
                report_rows.push(vec![format!("{number}."), text.clone()]);
            }
            ReportLine::Table(rows) => {
                tables.push(rows.clone());
                let rendered = rows
                    .iter()
                    .map(|row| row.join(" | "))
                    .collect::<Vec<_>>()
                    .join(" / ");
                body_number += 1;
                report_rows.push(vec![body_number.to_string(), rendered]);
            }
        }
    }

    let mut check_rows: Vec<Vec<String>> = vec![vec![
        "№".to_string(),
        "Что проверить".to_string(),
        "Готово".to_string(),
    ]];
    for (index, check) in payload
        .manual_checks
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
        .enumerate()
    {
        check_rows.push(vec![
            (index + 1).to_string(),
            check.to_string(),
            String::new(),
        ]);
    }

    let mut sheets: Vec<(String, Vec<u8>)> = vec![
        ("Отчёт".to_string(), xlsx_sheet_xml(&report_rows)),
        ("Проверки".to_string(), xlsx_sheet_xml(&check_rows)),
    ];
    for (index, table) in tables.iter().take(20).enumerate() {
        sheets.push((
            format!("Таблица {}", index + 1),
            xlsx_sheet_xml(table),
        ));
    }

    let mut content_types = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>",
    );
    for index in 0..sheets.len() {
        content_types.push_str(&format!(
            "<Override PartName=\"/xl/worksheets/sheet{}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>",
            index + 1
        ));
    }
    content_types.push_str("</Types>");

    let mut workbook = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets>",
    );
    for (index, (name, _)) in sheets.iter().enumerate() {
        workbook.push_str(&format!(
            "<sheet name=\"{}\" sheetId=\"{}\" r:id=\"rId{}\"/>",
            xml_escape(name),
            index + 1,
            index + 1
        ));
    }
    workbook.push_str("</sheets></workbook>");

    let mut workbook_rels = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">",
    );
    for index in 0..sheets.len() {
        workbook_rels.push_str(&format!(
            "<Relationship Id=\"rId{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{}.xml\"/>",
            index + 1,
            index + 1
        ));
    }
    workbook_rels.push_str(&format!(
        "<Relationship Id=\"rId{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>",
        sheets.len() + 1
    ));

    let styles = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts><fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills><borders count=\"1\"><border/></borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/><xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/></cellXfs></styleSheet>";
    let root_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>";

    let mut entries: Vec<(String, Vec<u8>)> = vec![
        ("[Content_Types].xml".to_string(), content_types.into_bytes()),
        ("_rels/.rels".to_string(), root_rels.as_bytes().to_vec()),
        ("xl/workbook.xml".to_string(), workbook.into_bytes()),
        (
            "xl/_rels/workbook.xml.rels".to_string(),
            workbook_rels.into_bytes(),
        ),
        ("xl/styles.xml".to_string(), styles.as_bytes().to_vec()),
    ];
    for (index, (_, data)) in sheets.into_iter().enumerate() {
        entries.push((format!("xl/worksheets/sheet{}.xml", index + 1), data));
    }
    let refs: Vec<(&str, Vec<u8>)> = entries
        .iter()
        .map(|(name, data)| (name.as_str(), data.clone()))
        .collect();
    build_zip(&refs)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload() -> ExportPayload {
        ExportPayload {
            title: "Контент-план для кофейни".to_string(),
            client: Some("Кофейня".to_string()),
            kind: Some("SMM-контент".to_string()),
            created_at: Some("19.12.2026".to_string()),
            text: String::new(),
            full_text: Some(
                "# План на неделю\n\n- Первый пост про **кофе**\n- Второй пост\n\n| День | Тема |\n| --- | --- |\n| Пн | Запуск |\n| Ср | Разбор |\n\n## Вывод\nТекст вывода.".to_string(),
            ),
            manual_checks: vec!["Проверить цены".to_string(), "Согласовать тон".to_string()],
            html: None,
            document: Some(serde_json::json!({"version": 1, "kind": "smm", "publications": [{"body": "Полный текст поста"}]})),
        }
    }

    fn response(format: &str) -> serde_json::Value {
        let raw = export_report(format.to_string(), serde_json::to_string(&payload()).unwrap());
        serde_json::from_str(&raw).unwrap()
    }

    fn bytes_of(format: &str) -> Vec<u8> {
        let value = response(format);
        assert_eq!(value["ok"], true, "format {format}: {value}");
        let b64 = value["base64"].as_str().unwrap();
        base64::engine::general_purpose::STANDARD.decode(b64).unwrap()
    }

    #[test]
    fn exports_html_json_and_names_file() {
        let html = bytes_of("html");
        let text = String::from_utf8(html).unwrap();
        assert!(text.contains("<!doctype html>"));
        assert!(text.contains("Первый пост про кофе"));
        assert!(text.contains("Проверить цены"));

        let json = bytes_of("json");
        let parsed: serde_json::Value = serde_json::from_slice(&json).unwrap();
        assert_eq!(parsed["title"], "Контент-план для кофейни");
        assert_eq!(parsed["document"]["publications"][0]["body"], "Полный текст поста");
        assert_eq!(response("json")["fileName"], "kontent-plan-dlya-kofeyni.json");
    }

    #[test]
    fn exports_valid_docx_zip() {
        let bytes = bytes_of("docx");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        assert!(archive.by_name("[Content_Types].xml").is_ok());
        let mut document = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("word/document.xml").unwrap(), &mut document)
            .unwrap();
        assert!(document.contains("Контент-план для кофейни"));
        assert!(document.contains("Проверить цены"));
        assert!(document.contains("<w:tbl>"));
    }

    #[test]
    fn exports_valid_xlsx_zip_with_sheets() {
        let bytes = bytes_of("xlsx");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut workbook = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("xl/workbook.xml").unwrap(), &mut workbook)
            .unwrap();
        assert!(workbook.contains("Отчёт"));
        assert!(workbook.contains("Проверки"));
        assert!(workbook.contains("Таблица 1"));
        let mut sheet = String::new();
        std::io::Read::read_to_string(
            &mut archive.by_name("xl/worksheets/sheet1.xml").unwrap(),
            &mut sheet,
        )
        .unwrap();
        assert!(sheet.contains("Текст отчёта"));
    }

    #[test]
    fn rejects_unknown_format() {
        let value = response("exe");
        assert_eq!(value["ok"], false);
        assert_eq!(value["error"]["code"], "unsupported_format");
    }
}

use std::io::{Cursor, Read};
use std::path::Path;

use calamine::{open_workbook_auto_from_rs, Data, Reader};
use html5ever::{parse_document as parse_html_document, tendril::TendrilSink};
use markup5ever_rcdom::{Handle, NodeData, RcDom};
use quick_xml::events::Event;
use quick_xml::Reader as XmlReader;
use serde::Serialize;
use sha2::{Digest, Sha256};
use zip::ZipArchive;

pub const MAX_FILE_BYTES: usize = 20 * 1024 * 1024;
const MAX_XML_BYTES: u64 = 32 * 1024 * 1024;
const MAX_CORE_XML_BYTES: u64 = 2 * 1024 * 1024;
const MAX_ZIP_ENTRIES: usize = 512;
const MAX_ZIP_ENTRY_BYTES: u64 = 32 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES: u64 = 96 * 1024 * 1024;
const MAX_BLOCKS: usize = 4000;
const MAX_TOTAL_CHARS: usize = 800_000;
const MAX_TABLE_ROWS: usize = 1000;
const MAX_TABLE_COLS: usize = 50;
const MAX_CELL_CHARS: usize = 2000;
const MAX_HTML_DEPTH: usize = 256;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseError {
    pub code: String,
    pub message: String,
}

impl ParseError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedDoc {
    pub version: u32,
    pub file_name: String,
    pub format: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub title: String,
    pub metadata: Metadata,
    pub blocks: Vec<Block>,
    pub warnings: Vec<String>,
    pub truncated: bool,
    pub stats: Stats,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    pub title: Option<String>,
    pub author: Option<String>,
    pub created_at: Option<String>,
    pub sheets: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Block {
    Heading {
        id: String,
        level: u8,
        text: String,
    },
    Paragraph {
        id: String,
        text: String,
    },
    List {
        id: String,
        ordered: bool,
        items: Vec<String>,
    },
    Table {
        id: String,
        rows: Vec<Vec<String>>,
    },
    Sheet {
        id: String,
        name: String,
        rows: Vec<Vec<String>>,
    },
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub blocks: usize,
    pub chars: usize,
    pub headings: usize,
    pub paragraphs: usize,
    pub lists: usize,
    pub tables: usize,
    pub sheets: usize,
}

#[derive(Debug, Serialize)]
struct ParseResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    document: Option<NormalizedDoc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<ParseError>,
}

pub fn parse_document_json(file_name: &str, bytes: &[u8]) -> String {
    let response = match parse_bytes(file_name, bytes) {
        Ok(document) => ParseResponse {
            ok: true,
            document: Some(document),
            error: None,
        },
        Err(error) => ParseResponse {
            ok: false,
            document: None,
            error: Some(error),
        },
    };
    serde_json::to_string(&response).unwrap_or_else(|_| {
        "{\"ok\":false,\"error\":{\"code\":\"internal\",\"message\":\"Не удалось сформировать ответ\"}}"
            .to_string()
    })
}

fn parse_bytes(file_name: &str, bytes: &[u8]) -> Result<NormalizedDoc, ParseError> {
    if bytes.is_empty() {
        return Err(ParseError::new("empty_file", "Файл пустой"));
    }
    if bytes.len() > MAX_FILE_BYTES {
        return Err(ParseError::new(
            "file_too_large",
            format!(
                "Файл больше {} МБ. Импортируйте документ меньшего размера.",
                MAX_FILE_BYTES / (1024 * 1024)
            ),
        ));
    }
    let digest = Sha256::digest(bytes);
    let sha256: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    let mut document = parse_by_extension(file_name, bytes)?;
    document.size_bytes = bytes.len() as u64;
    document.sha256 = sha256;
    Ok(document)
}

fn parse_by_extension(file_name: &str, bytes: &[u8]) -> Result<NormalizedDoc, ParseError> {
    let clean_name = Path::new(file_name)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(file_name);
    let ext = clean_name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "html" | "htm" => parse_html(clean_name, bytes),
        "docx" => parse_docx(clean_name, bytes),
        "xlsx" => parse_xlsx(clean_name, bytes),
        "docm" | "xlsm" => Err(ParseError::new(
            "macro_not_supported",
            "Файлы с макросами (.docm, .xlsm) не поддерживаются. Сохраните документ как .docx или .xlsx.",
        )),
        "doc" | "xls" => Err(ParseError::new(
            "legacy_format",
            "Старый формат Word/Excel не поддерживается. Сохраните документ как .docx или .xlsx.",
        )),
        "pdf" => Err(ParseError::new(
            "unsupported_format",
            "PDF пока не поддерживается. Импортируйте HTML, DOCX или XLSX.",
        )),
        _ => Err(ParseError::new(
            "unsupported_format",
            "Поддерживаются HTML, DOCX и XLSX.",
        )),
    }
}

fn warn_once(warnings: &mut Vec<String>, message: &str) {
    if !warnings.iter().any(|item| item == message) {
        warnings.push(message.to_string());
    }
}

struct Builder {
    blocks: Vec<Block>,
    warnings: Vec<String>,
    truncated: bool,
    chars: usize,
    stats: Stats,
}

impl Builder {
    fn new() -> Self {
        Self {
            blocks: Vec::new(),
            warnings: Vec::new(),
            truncated: false,
            chars: 0,
            stats: Stats::default(),
        }
    }

    fn next_id(&self) -> String {
        format!("b{}", self.blocks.len() + 1)
    }

    fn mark_truncated(&mut self, message: &str) {
        self.truncated = true;
        warn_once(&mut self.warnings, message);
    }

    fn can_add(&mut self, chars: usize) -> Option<String> {
        if self.blocks.len() >= MAX_BLOCKS {
            self.mark_truncated("Документ слишком большой: показана только часть содержимого.");
            return None;
        }
        if self.chars.saturating_add(chars) > MAX_TOTAL_CHARS {
            self.mark_truncated("Документ слишком большой: показана только часть содержимого.");
            return None;
        }
        Some(self.next_id())
    }

    fn add_heading(&mut self, level: u8, text: &str) {
        let text = normalize_ws(text);
        if text.is_empty() {
            return;
        }
        let chars = text.chars().count();
        let Some(id) = self.can_add(chars) else { return };
        self.chars += chars;
        self.stats.headings += 1;
        self.blocks.push(Block::Heading {
            id,
            level: level.clamp(1, 6),
            text,
        });
    }

    fn add_paragraph(&mut self, text: &str) {
        let text = normalize_ws(text);
        if text.is_empty() {
            return;
        }
        let chars = text.chars().count();
        let Some(id) = self.can_add(chars) else { return };
        self.chars += chars;
        self.stats.paragraphs += 1;
        self.blocks.push(Block::Paragraph { id, text });
    }

    fn add_list(&mut self, ordered: bool, items: &[String]) {
        let items: Vec<String> = items
            .iter()
            .map(|item| normalize_ws(item))
            .filter(|item| !item.is_empty())
            .collect();
        if items.is_empty() {
            return;
        }
        let chars: usize = items.iter().map(|item| item.chars().count()).sum();
        let Some(id) = self.can_add(chars) else { return };
        self.chars += chars;
        self.stats.lists += 1;
        self.blocks.push(Block::List {
            id,
            ordered,
            items,
        });
    }

    fn clean_rows(&mut self, raw_rows: Vec<Vec<String>>) -> Vec<Vec<String>> {
        let mut rows = Vec::new();
        let mut row_truncated = false;
        for raw in raw_rows {
            if rows.len() >= MAX_TABLE_ROWS {
                row_truncated = true;
                break;
            }
            if raw.len() > MAX_TABLE_COLS {
                row_truncated = true;
            }
            let mut cells: Vec<String> = raw
                .into_iter()
                .take(MAX_TABLE_COLS)
                .map(|cell| normalize_ws(&cell))
                .collect();
            for cell in &mut cells {
                if cell.chars().count() > MAX_CELL_CHARS {
                    cell.truncate(
                        cell.char_indices()
                            .nth(MAX_CELL_CHARS)
                            .map(|(idx, _)| idx)
                            .unwrap_or(cell.len()),
                    );
                    cell.push('…');
                    row_truncated = true;
                }
            }
            while cells.last().map(|cell| cell.is_empty()).unwrap_or(false) {
                cells.pop();
            }
            if cells.is_empty() {
                continue;
            }
            rows.push(cells);
        }
        if row_truncated {
            self.mark_truncated("Таблицы обрезаны: слишком много строк, столбцов или текста в ячейках.");
        }
        rows
    }

    fn add_table(&mut self, raw_rows: Vec<Vec<String>>) {
        let rows = self.clean_rows(raw_rows);
        if rows.is_empty() {
            return;
        }
        let mut chars: usize = 0;
        let mut kept_rows = Vec::new();
        for row in rows {
            let row_chars: usize = row.iter().map(|cell| cell.chars().count()).sum();
            if kept_rows.len() >= MAX_TABLE_ROWS
                || self.chars.saturating_add(chars).saturating_add(row_chars) > MAX_TOTAL_CHARS
            {
                self.mark_truncated("Документ слишком большой: показана только часть содержимого.");
                break;
            }
            chars += row_chars;
            kept_rows.push(row);
        }
        if kept_rows.is_empty() {
            return;
        }
        let Some(id) = self.can_add(chars) else { return };
        self.chars += chars;
        self.stats.tables += 1;
        self.blocks.push(Block::Table {
            id,
            rows: kept_rows,
        });
    }

    fn add_sheet(&mut self, name: &str, raw_rows: Vec<Vec<String>>) {
        let rows = self.clean_rows(raw_rows);
        if rows.is_empty() {
            return;
        }
        let mut chars: usize = 0;
        let mut kept_rows = Vec::new();
        for row in rows {
            let row_chars: usize = row.iter().map(|cell| cell.chars().count()).sum();
            if kept_rows.len() >= MAX_TABLE_ROWS
                || self.chars.saturating_add(chars).saturating_add(row_chars) > MAX_TOTAL_CHARS
            {
                self.mark_truncated("Документ слишком большой: показана только часть содержимого.");
                break;
            }
            chars += row_chars;
            kept_rows.push(row);
        }
        if kept_rows.is_empty() {
            return;
        }
        let Some(id) = self.can_add(chars) else { return };
        self.chars += chars;
        self.stats.sheets += 1;
        self.blocks.push(Block::Sheet {
            id,
            name: name.to_string(),
            rows: kept_rows,
        });
    }

    fn finish(mut self, file_name: &str, format: &str, title: &str, metadata: Metadata) -> NormalizedDoc {
        if self.blocks.is_empty() {
            warn_once(
                &mut self.warnings,
                "В документе не найдено текста или таблиц.",
            );
        }
        self.stats.blocks = self.blocks.len();
        self.stats.chars = self.chars;
        NormalizedDoc {
            version: 1,
            file_name: file_name.to_string(),
            format: format.to_string(),
            size_bytes: 0,
            sha256: String::new(),
            title: title.to_string(),
            metadata,
            blocks: self.blocks,
            warnings: self.warnings,
            truncated: self.truncated,
            stats: self.stats,
        }
    }
}

fn normalize_ws(input: &str) -> String {
    let mut out = String::new();
    let mut pending_space = false;
    for ch in input.chars() {
        if ch.is_whitespace() || ch == '\u{00a0}' || ch == '\u{200b}' || ch == '\u{feff}' {
            pending_space = !out.is_empty();
        } else if ch.is_control() {
            pending_space = !out.is_empty();
        } else {
            if pending_space {
                out.push(' ');
                pending_space = false;
            }
            out.push(ch);
        }
    }
    out
}

fn file_title(file_name: &str) -> String {
    Path::new(file_name)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .map(|stem| normalize_ws(stem))
        .filter(|stem| !stem.is_empty())
        .unwrap_or_else(|| "Документ".to_string())
}

fn truncate_title(input: &str, limit: usize) -> String {
    let mut cleaned = normalize_ws(input);
    if cleaned.chars().count() > limit {
        cleaned = cleaned
            .chars()
            .take(limit.saturating_sub(1))
            .collect::<String>()
            + "…";
    }
    cleaned
}

// ---------------------------------------------------------------- HTML ----

#[derive(Default)]
struct HtmlStats {
    sanitized: usize,
    handlers: usize,
}

fn parse_html(file_name: &str, bytes: &[u8]) -> Result<NormalizedDoc, ParseError> {
    if bytes.iter().take(4096).any(|byte| *byte == 0) {
        return Err(ParseError::new(
            "invalid_document",
            "Файл повреждён или не является HTML.",
        ));
    }
    let text = String::from_utf8_lossy(bytes);
    let trimmed = text.trim_start_matches('\u{feff}').trim_start();
    let mut chars = trimmed.chars();
    let first = chars.next();
    let second = chars.next();
    let looks_like_html = first == Some('<')
        && matches!(second, Some(ch) if ch.is_ascii_alphabetic() || ch == '!' || ch == '/');
    if !looks_like_html {
        return Err(ParseError::new(
            "invalid_document",
            "Файл не похож на HTML: не найден тег в начале документа.",
        ));
    }
    if !html_depth_within_limit(trimmed, MAX_HTML_DEPTH) {
        return Err(ParseError::new(
            "too_complex",
            "HTML слишком глубоко вложен. Сохраните страницу в другом формате.",
        ));
    }
    let mut input = bytes;
    let dom = parse_html_document(RcDom::default(), Default::default())
        .from_utf8()
        .read_from(&mut input)
        .map_err(|_| ParseError::new("invalid_document", "Не удалось прочитать HTML"))?;

    let mut metadata = Metadata::default();
    let mut html_title: Option<String> = None;
    collect_html_meta(&dom.document, &mut html_title, &mut metadata);
    let body = find_first(&dom.document, "body").unwrap_or_else(|| dom.document.clone());

    let mut builder = Builder::new();
    let mut stats = HtmlStats::default();
    html_walk_container(&body, &mut builder, &mut stats, 0);
    if stats.sanitized > 0 {
        warn_once(
            &mut builder.warnings,
            &format!(
                "Удалены скрипты, стили и внешние вставки: {}.",
                stats.sanitized
            ),
        );
    }
    if stats.handlers > 0 {
        warn_once(
            &mut builder.warnings,
            &format!("Удалены обработчики событий: {}.", stats.handlers),
        );
    }
    if let Some(title) = html_title.as_deref() {
        metadata.title = Some(truncate_title(title, 200));
    }
    let first_heading = builder.blocks.iter().find_map(|block| match block {
        Block::Heading { text, .. } => Some(text.clone()),
        _ => None,
    });
    let title = metadata
        .title
        .clone()
        .or(first_heading)
        .unwrap_or_else(|| file_title(file_name));
    Ok(builder.finish(file_name, "html", &title, metadata))
}

fn html_depth_within_limit(text: &str, limit: usize) -> bool {
    let bytes = text.as_bytes();
    let mut index = 0;
    let mut depth = 0usize;
    while index < bytes.len() {
        if bytes[index] != b'<' {
            index += 1;
            continue;
        }
        let rest = &bytes[index..];
        if rest.starts_with(b"<!--") {
            if let Some(pos) = find_bytes(&rest[4..], b"-->") {
                index += 4 + pos + 3;
                continue;
            }
            break;
        }
        if rest.starts_with(b"<![CDATA[") {
            if let Some(pos) = find_bytes(&rest[9..], b"]]>") {
                index += 9 + pos + 3;
                continue;
            }
            break;
        }
        if index + 1 >= bytes.len() {
            break;
        }
        let next = bytes[index + 1];
        if next == b'!' || next == b'?' {
            if let Some(end) = find_tag_end(bytes, index + 2) {
                index = end;
                continue;
            }
            break;
        }
        let closing = next == b'/';
        let mut cursor = if closing { index + 2 } else { index + 1 };
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        let name_start = cursor;
        while cursor < bytes.len()
            && (bytes[cursor].is_ascii_alphanumeric()
                || matches!(bytes[cursor], b'-' | b'_' | b':' | b'.'))
        {
            cursor += 1;
        }
        let name = text[name_start..cursor].to_ascii_lowercase();
        let Some(end) = find_tag_end(bytes, cursor) else {
            break;
        };
        let self_closing = end >= 2 && bytes[end - 2] == b'/';
        if !closing && !self_closing && (name == "script" || name == "style") {
            index = skip_raw_text(bytes, end, &name);
            continue;
        }
        if closing {
            depth = depth.saturating_sub(1);
        } else if !self_closing && !is_void_html_tag(&name) {
            depth += 1;
            if depth > limit {
                return false;
            }
        }
        index = end;
    }
    true
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

fn find_tag_end(bytes: &[u8], mut cursor: usize) -> Option<usize> {
    let mut quote: Option<u8> = None;
    while cursor < bytes.len() {
        let byte = bytes[cursor];
        if let Some(q) = quote {
            if byte == q {
                quote = None;
            }
        } else if byte == b'"' || byte == b'\'' {
            quote = Some(byte);
        } else if byte == b'>' {
            return Some(cursor + 1);
        }
        cursor += 1;
    }
    None
}

fn skip_raw_text(bytes: &[u8], mut cursor: usize, name: &str) -> usize {
    let close = format!("</{}", name);
    while cursor + close.len() <= bytes.len() {
        if bytes[cursor] == b'<' && bytes[cursor..].len() >= close.len() {
            let candidate = &bytes[cursor..cursor + close.len()];
            if candidate.eq_ignore_ascii_case(close.as_bytes()) {
                return find_tag_end(bytes, cursor + close.len()).unwrap_or(bytes.len());
            }
        }
        cursor += 1;
    }
    bytes.len()
}

fn is_void_html_tag(tag: &str) -> bool {
    matches!(
        tag,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

fn find_first(node: &Handle, tag: &str) -> Option<Handle> {
    if let NodeData::Element { name, .. } = &node.data {
        if name.local.to_string().eq_ignore_ascii_case(tag) {
            return Some(node.clone());
        }
    }
    for child in node.children.borrow().iter() {
        if let Some(found) = find_first(child, tag) {
            return Some(found);
        }
    }
    None
}

fn collect_html_meta(node: &Handle, title: &mut Option<String>, metadata: &mut Metadata) {
    if let NodeData::Element { name, attrs, .. } = &node.data {
        let tag = name.local.to_string().to_ascii_lowercase();
        if tag == "title" && title.is_none() {
            let mut text = String::new();
            let mut stats = HtmlStats::default();
            html_inline_text(node, &mut text, &mut stats, 0);
            let cleaned = normalize_ws(&text);
            if !cleaned.is_empty() {
                *title = Some(cleaned);
            }
        } else if tag == "meta" {
            let mut key: Option<String> = None;
            let mut content: Option<String> = None;
            for attr in attrs.borrow().iter() {
                let attr_name = attr.name.local.to_string().to_ascii_lowercase();
                let value = attr.value.to_string();
                match attr_name.as_str() {
                    "name" => key = Some(value.to_ascii_lowercase()),
                    "property" => {
                        if key.is_none() {
                            key = Some(value.to_ascii_lowercase());
                        }
                    }
                    "content" => content = Some(value),
                    _ => {}
                }
            }
            if let (Some(key), Some(content)) = (key, content) {
                if key == "author" || key == "article:author" {
                    let cleaned = normalize_ws(&content);
                    if !cleaned.is_empty() && metadata.author.is_none() {
                        metadata.author = Some(truncate_title(&cleaned, 120));
                    }
                }
            }
        }
    }
    for child in node.children.borrow().iter() {
        collect_html_meta(child, title, metadata);
    }
}

fn is_forbidden_html_tag(tag: &str) -> bool {
    matches!(
        tag,
        "script"
            | "style"
            | "noscript"
            | "template"
            | "iframe"
            | "object"
            | "embed"
            | "svg"
            | "canvas"
            | "form"
            | "input"
            | "button"
            | "select"
            | "textarea"
    )
}

fn is_inline_html_tag(tag: &str) -> bool {
    matches!(
        tag,
        "a" | "abbr"
            | "b"
            | "bdi"
            | "bdo"
            | "br"
            | "cite"
            | "code"
            | "data"
            | "del"
            | "dfn"
            | "em"
            | "i"
            | "img"
            | "ins"
            | "kbd"
            | "label"
            | "mark"
            | "q"
            | "s"
            | "samp"
            | "small"
            | "span"
            | "strong"
            | "sub"
            | "sup"
            | "time"
            | "u"
            | "var"
            | "wbr"
    )
}

fn html_inline_text(node: &Handle, out: &mut String, stats: &mut HtmlStats, depth: usize) {
    if depth > MAX_HTML_DEPTH {
        return;
    }
    match &node.data {
        NodeData::Text { contents } => {
            out.push_str(&contents.borrow());
        }
        NodeData::Element { name, attrs, .. } => {
            let tag = name.local.to_string().to_ascii_lowercase();
            if is_forbidden_html_tag(&tag) {
                stats.sanitized += 1;
                return;
            }
            let has_handler = attrs
                .borrow()
                .iter()
                .any(|attr| attr.name.local.to_string().to_ascii_lowercase().starts_with("on"));
            if has_handler {
                stats.handlers += 1;
            }
            if tag == "br" {
                out.push(' ');
                return;
            }
            if tag == "img" {
                return;
            }
            for child in node.children.borrow().iter() {
                html_inline_text(child, out, stats, depth + 1);
            }
        }
        _ => {}
    }
}

fn html_text(node: &Handle, stats: &mut HtmlStats) -> String {
    let mut text = String::new();
    html_inline_text(node, &mut text, stats, 0);
    normalize_ws(&text)
}

fn html_walk_container(node: &Handle, builder: &mut Builder, stats: &mut HtmlStats, depth: usize) {
    if depth > MAX_HTML_DEPTH {
        builder.mark_truncated("HTML слишком глубоко вложен: показана только часть содержимого.");
        return;
    }
    let mut pending = String::new();
    for child in node.children.borrow().iter() {
        match &child.data {
            NodeData::Text { contents } => {
                pending.push_str(&contents.borrow());
            }
            NodeData::Element { name, attrs, .. } => {
                let tag = name.local.to_string().to_ascii_lowercase();
                if is_forbidden_html_tag(&tag) {
                    stats.sanitized += 1;
                    continue;
                }
                let has_handler = attrs
                    .borrow()
                    .iter()
                    .any(|attr| attr.name.local.to_string().to_ascii_lowercase().starts_with("on"));
                if has_handler {
                    stats.handlers += 1;
                }
                if tag == "br" {
                    pending.push(' ');
                    continue;
                }
                let is_heading = tag.len() == 2
                    && tag.starts_with('h')
                    && matches!(tag.as_bytes()[1], b'1'..=b'6');
                if is_heading {
                    flush_pending(&mut pending, builder);
                    let level = tag.as_bytes()[1] - b'0';
                    let text = html_text(child, stats);
                    builder.add_heading(level, &text);
                    continue;
                }
                match tag.as_str() {
                    "p" | "pre" | "dt" | "dd" | "figcaption" => {
                        flush_pending(&mut pending, builder);
                        let text = html_text(child, stats);
                        builder.add_paragraph(&text);
                    }
                    "ul" | "ol" => {
                        flush_pending(&mut pending, builder);
                        let ordered = tag == "ol";
                        let mut items = Vec::new();
                        for item in child.children.borrow().iter() {
                            if let NodeData::Element { name, .. } = &item.data {
                                if name.local.to_string().eq_ignore_ascii_case("li") {
                                    let text = html_text(item, stats);
                                    if !text.is_empty() {
                                        items.push(text);
                                    }
                                }
                            }
                        }
                        builder.add_list(ordered, &items);
                    }
                    "table" => {
                        flush_pending(&mut pending, builder);
                        let mut rows = Vec::new();
                        html_collect_rows(child, stats, &mut rows);
                        builder.add_table(rows);
                    }
                    "img" | "wbr" | "hr" => {}
                    "blockquote" => {
                        flush_pending(&mut pending, builder);
                        html_walk_container(child, builder, stats, depth + 1);
                    }
                    _ if is_inline_html_tag(&tag) => {
                        html_inline_text(child, &mut pending, stats, depth + 1);
                    }
                    _ => {
                        flush_pending(&mut pending, builder);
                        html_walk_container(child, builder, stats, depth + 1);
                    }
                }
            }
            _ => {}
        }
    }
    flush_pending(&mut pending, builder);
}

fn flush_pending(pending: &mut String, builder: &mut Builder) {
    if pending.trim().is_empty() {
        pending.clear();
        return;
    }
    let text = normalize_ws(pending);
    pending.clear();
    builder.add_paragraph(&text);
}

fn is_table_section_tag(tag: &str) -> bool {
    matches!(tag, "thead" | "tbody" | "tfoot")
}

fn html_collect_rows(node: &Handle, stats: &mut HtmlStats, rows: &mut Vec<Vec<String>>) {
    for child in node.children.borrow().iter() {
        if let NodeData::Element { name, .. } = &child.data {
            let tag = name.local.to_string().to_ascii_lowercase();
            if tag == "tr" {
                let mut cells = Vec::new();
                for cell in child.children.borrow().iter() {
                    if let NodeData::Element { name, .. } = &cell.data {
                        let cell_tag = name.local.to_string().to_ascii_lowercase();
                        if cell_tag == "td" || cell_tag == "th" {
                            let text = html_text(cell, stats);
                            cells.push(text);
                        }
                    }
                }
                if !cells.is_empty() {
                    rows.push(cells);
                }
            } else if is_table_section_tag(&tag) {
                html_collect_rows(child, stats, rows);
            }
        }
    }
}

// ---------------------------------------------------------------- DOCX ----

fn read_zip_entry(
    archive: &mut ZipArchive<Cursor<&[u8]>>,
    name: &str,
    limit: u64,
) -> Result<Vec<u8>, ParseError> {
    let file = archive.by_name(name).map_err(|_| {
        ParseError::new(
            "invalid_document",
            format!("В архиве документа не найден обязательный файл {name}."),
        )
    })?;
    if file.encrypted() {
        return Err(ParseError::new(
            "encrypted_document",
            "Зашифрованные документы не поддерживаются.",
        ));
    }
    if file.size() > limit {
        return Err(ParseError::new(
            "too_complex",
            "Документ слишком большой после распаковки.",
        ));
    }
    let mut data = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut data)
        .map_err(|_| ParseError::new("invalid_document", "Не удалось распаковать документ."))?;
    if data.len() as u64 > limit {
        return Err(ParseError::new(
            "too_complex",
            "Документ слишком большой после распаковки.",
        ));
    }
    Ok(data)
}

fn validate_zip(bytes: &[u8], kind: &str) -> Result<(), ParseError> {
    if bytes.len() < 4 || &bytes[..2] != b"PK" {
        return Err(ParseError::new(
            "invalid_document",
            format!("Файл не похож на {kind}: повреждён заголовок архива."),
        ));
    }
    let mut archive = ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| ParseError::new("invalid_document", format!("Не удалось открыть {kind}.")))?;
    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(ParseError::new(
            "too_complex",
            "Архив документа содержит слишком много файлов.",
        ));
    }
    let mut total: u64 = 0;
    for index in 0..archive.len() {
        let file = archive
            .by_index(index)
            .map_err(|_| ParseError::new("invalid_document", format!("{kind} повреждён.")))?;
        if file.encrypted() {
            return Err(ParseError::new(
                "encrypted_document",
                "Зашифрованные документы не поддерживаются.",
            ));
        }
        let size = file.size();
        if size > MAX_ZIP_ENTRY_BYTES {
            return Err(ParseError::new(
                "too_complex",
                "Документ слишком большой после распаковки.",
            ));
        }
        total = total.saturating_add(size);
        if total > MAX_ZIP_TOTAL_BYTES {
            return Err(ParseError::new(
                "too_complex",
                "Документ слишком большой после распаковки.",
            ));
        }
    }
    Ok(())
}

fn local_name(text: &str) -> String {
    text.rsplit(':').next().unwrap_or(text).to_ascii_lowercase()
}

fn resolve_entity(name: &str) -> String {
    match name {
        "amp" => "&".to_string(),
        "lt" => "<".to_string(),
        "gt" => ">".to_string(),
        "quot" => "\"".to_string(),
        "apos" => "'".to_string(),
        _ => {
            if let Some(rest) = name.strip_prefix('#') {
                let code = if let Some(hex) = rest.strip_prefix('x').or_else(|| rest.strip_prefix('X')) {
                    u32::from_str_radix(hex, 16).ok()
                } else {
                    rest.parse::<u32>().ok()
                };
                if let Some(code) = code {
                    if let Some(ch) = char::from_u32(code) {
                        return ch.to_string();
                    }
                }
            }
            String::new()
        }
    }
}

fn attr_value(attributes: &mut quick_xml::events::attributes::Attributes<'_>, wanted: &str) -> Option<String> {
    for attr in attributes.flatten() {
        if local_name(attr.key.as_ref()) == wanted {
            if let Ok(value) = attr.normalized_value(quick_xml::XmlVersion::Implicit1_0) {
                return Some(value.into_owned());
            }
        }
    }
    None
}


struct DocxState {
    builder: Builder,
    p_text: String,
    p_style: Option<String>,
    outline_lvl: Option<u8>,
    p_is_list: bool,
    in_cell: bool,
    list_items: Vec<String>,
    table_depth: usize,
    rows: Vec<Vec<String>>,
    current_row: Option<Vec<String>>,
    current_cell: Option<String>,
    capture_text: bool,
    deleted_depth: usize,
}

impl DocxState {
    fn new() -> Self {
        Self {
            builder: Builder::new(),
            p_text: String::new(),
            p_style: None,
            outline_lvl: None,
            p_is_list: false,
            in_cell: false,
            list_items: Vec::new(),
            table_depth: 0,
            rows: Vec::new(),
            current_row: None,
            current_cell: None,
            capture_text: false,
            deleted_depth: 0,
        }
    }

    fn begin_paragraph(&mut self) {
        self.p_text.clear();
        self.p_style = None;
        self.outline_lvl = None;
        self.p_is_list = false;
    }

    fn flush_list(&mut self) {
        if !self.list_items.is_empty() {
            let items = std::mem::take(&mut self.list_items);
            self.builder.add_list(false, &items);
        }
    }

    fn flush_paragraph(&mut self) {
        let text = normalize_ws(&self.p_text);
        self.p_text.clear();
        let style = self.p_style.take();
        let outline = self.outline_lvl.take();
        let is_list = self.p_is_list;
        self.p_is_list = false;
        if text.is_empty() {
            return;
        }
        if is_list {
            self.list_items.push(text);
            return;
        }
        self.flush_list();
        if let Some(level) = heading_level(style.as_deref(), outline) {
            self.builder.add_heading(level, &text);
        } else {
            self.builder.add_paragraph(&text);
        }
    }

    fn append_text(&mut self, text: &str) {
        if self.deleted_depth > 0 {
            return;
        }
        if self.in_cell {
            if let Some(cell) = &mut self.current_cell {
                cell.push_str(text);
                return;
            }
        }
        if self.capture_text {
            self.p_text.push_str(text);
        }
    }
}

fn heading_level(style: Option<&str>, outline: Option<u8>) -> Option<u8> {
    if let Some(level) = outline {
        if level <= 8 {
            return Some((level + 1).clamp(1, 6));
        }
    }
    let style = style?.to_ascii_lowercase();
    if style == "title" {
        return Some(1);
    }
    if style.contains("heading") || style.contains("заголовок") {
        let digits: String = style.chars().filter(|ch| ch.is_ascii_digit()).collect();
        if let Ok(level) = digits.parse::<u8>() {
            if level >= 1 {
                return Some(level.clamp(1, 6));
            }
        }
        return Some(1);
    }
    None
}

fn handle_docx_start(
    xml: &XmlReader<&[u8]>,
    start: &quick_xml::events::BytesStart<'_>,
    empty: bool,
    state: &mut DocxState,
) -> Result<(), ParseError> {
    let tag = local_name(start.name().as_ref());
    match tag.as_str() {
        "p" => {
            if !empty {
                state.begin_paragraph();
            }
        }
        "pstyle" => {
            let mut attrs = start.attributes();
            if let Some(value) = attr_value(&mut attrs, "val") {
                state.p_style = Some(value);
            }
        }
        "outlinelvl" => {
            let mut attrs = start.attributes();
            if let Some(value) = attr_value(&mut attrs, "val") {
                state.outline_lvl = value.parse::<u8>().ok();
            }
        }
        "numpr" => {
            if !empty {
                state.p_is_list = true;
            }
        }
        "tbl" => {
            if !empty {
                if state.table_depth == 0 {
                    state.rows.clear();
                    state.flush_list();
                    state.flush_paragraph();
                }
                state.table_depth += 1;
            }
        }
        "tr" => {
            if state.table_depth == 1 && !empty {
                state.current_row = Some(Vec::new());
            }
        }
        "tc" => {
            if state.table_depth == 1 && !empty {
                state.current_cell = Some(String::new());
                state.in_cell = true;
            }
        }
        "t" => {
            if !empty {
                state.capture_text = true;
            }
        }
        "tab" | "br" | "cr" => {
            if state.in_cell {
                if let Some(cell) = &mut state.current_cell {
                    cell.push(' ');
                }
            } else {
                state.p_text.push(' ');
            }
        }
        "del" | "movefrom" => {
            if !empty {
                state.deleted_depth += 1;
            }
        }
        _ => {
            let _ = xml;
        }
    }
    Ok(())
}

fn handle_docx_end(end: &quick_xml::events::BytesEnd<'_>, state: &mut DocxState) -> Result<(), ParseError> {
    let tag = local_name(end.name().as_ref());
    match tag.as_str() {
        "t" => state.capture_text = false,
        "p" => {
            if state.table_depth > 0 {
                if let Some(cell) = &mut state.current_cell {
                    if !cell.is_empty() && !cell.ends_with(char::is_whitespace) {
                        cell.push(' ');
                    }
                }
            } else {
                state.flush_paragraph();
            }
        }
        "tc" => {
            if state.table_depth == 1 {
                if let Some(cell) = state.current_cell.take() {
                    if let Some(row) = state.current_row.as_mut() {
                        row.push(cell);
                    }
                }
                state.in_cell = false;
            }
        }
        "tr" => {
            if state.table_depth == 1 {
                if let Some(cells) = state.current_row.take() {
                    state.rows.push(cells);
                }
            }
        }
        "tbl" => {
            if state.table_depth > 0 {
                state.table_depth -= 1;
                if state.table_depth == 0 {
                    let rows = std::mem::take(&mut state.rows);
                    state.builder.add_table(rows);
                }
            }
        }
        "del" | "movefrom" => state.deleted_depth = state.deleted_depth.saturating_sub(1),
        _ => {}
    }
    Ok(())
}

fn parse_docx(file_name: &str, bytes: &[u8]) -> Result<NormalizedDoc, ParseError> {
    validate_zip(bytes, "DOCX")?;
    let mut archive = ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| ParseError::new("invalid_document", "Не удалось открыть DOCX."))?;
    let xml_bytes = read_zip_entry(&mut archive, "word/document.xml", MAX_XML_BYTES)?;
    let xml_text = String::from_utf8(xml_bytes)
        .map_err(|_| ParseError::new("invalid_document", "DOCX содержит некорректный XML."))?;
    let mut metadata = Metadata::default();
    if let Ok(core_bytes) = read_zip_entry(&mut archive, "docProps/core.xml", MAX_CORE_XML_BYTES) {
        if let Ok(core_text) = String::from_utf8(core_bytes) {
            parse_core_xml(&core_text, &mut metadata);
        }
    }
    if metadata.title.is_none() {
        if let Ok(app_bytes) = read_zip_entry(&mut archive, "docProps/app.xml", MAX_CORE_XML_BYTES) {
            if let Ok(app_text) = String::from_utf8(app_bytes) {
                let mut app_meta = Metadata::default();
                parse_core_xml(&app_text, &mut app_meta);
                metadata.title = app_meta.title;
            }
        }
    }

    let mut reader = XmlReader::from_str(&xml_text);
    reader.config_mut().allow_dangling_amp = true;
    let mut state = DocxState::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(start)) => handle_docx_start(&reader, &start, false, &mut state)?,
            Ok(Event::Empty(start)) => handle_docx_start(&reader, &start, true, &mut state)?,
            Ok(Event::End(end)) => handle_docx_end(&end, &mut state)?,
            Ok(Event::Text(text)) => {
                if state.capture_text || state.table_depth > 0 {
                    state.append_text(&text.xml10_content());
                }
            }
            Ok(Event::CData(data)) => {
                if state.capture_text || state.table_depth > 0 {
                    state.append_text(&data.xml10_content());
                }
            }
            Ok(Event::GeneralRef(reference)) => {
                let decoded = resolve_entity(&reference);
                if !decoded.is_empty() && (state.capture_text || state.table_depth > 0) {
                    state.append_text(&decoded);
                }
            }
            Ok(Event::Eof) => break,
            Ok(_) => {}
            Err(error) => {
                return Err(ParseError::new(
                    "invalid_document",
                    format!("Не удалось разобрать DOCX: {error}"),
                ))
            }
        }
    }
    state.flush_list();
    if state.table_depth == 0 {
        state.flush_paragraph();
    }
    if metadata.title.is_none() {
        if let Some(Block::Heading { text, .. }) = state
            .builder
            .blocks
            .iter()
            .find(|block| matches!(block, Block::Heading { .. }))
        {
            metadata.title = Some(truncate_title(text, 200));
        }
    }
    let title = metadata
        .title
        .clone()
        .unwrap_or_else(|| file_title(file_name));
    let builder = state.builder;
    Ok(builder.finish(file_name, "docx", &title, metadata))
}

fn parse_core_xml(xml: &str, metadata: &mut Metadata) {
    let mut reader = XmlReader::from_str(xml);
    reader.config_mut().allow_dangling_amp = true;
    let mut current: Option<String> = None;
    let mut buffer = String::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(start)) => {
                let tag = local_name(start.name().as_ref());
                if matches!(tag.as_str(), "title" | "creator" | "created" | "subject") {
                    current = Some(tag);
                    buffer.clear();
                } else {
                    current = None;
                }
            }
            Ok(Event::Text(text)) => {
                if current.is_some() {
                    buffer.push_str(&text.xml10_content());
                }
            }
            Ok(Event::CData(data)) => {
                if current.is_some() {
                    buffer.push_str(&data.xml10_content());
                }
            }
            Ok(Event::GeneralRef(reference)) => {
                if current.is_some() {
                    buffer.push_str(&resolve_entity(&reference));
                }
            }
            Ok(Event::End(_)) => {
                if let Some(tag) = current.take() {
                    let value = normalize_ws(&buffer);
                    if !value.is_empty() {
                        match tag.as_str() {
                            "title" => {
                                if metadata.title.is_none() {
                                    metadata.title = Some(truncate_title(&value, 200));
                                }
                            }
                            "creator" => {
                                if metadata.author.is_none() {
                                    metadata.author = Some(truncate_title(&value, 120));
                                }
                            }
                            "created" => {
                                if metadata.created_at.is_none() {
                                    metadata.created_at = Some(value);
                                }
                            }
                            _ => {}
                        }
                    }
                }
            }
            Ok(Event::Eof) => break,
            Ok(_) => {}
            Err(_) => break,
        }
    }
}

// --------------------------------------------------------------- XLSX ----

fn parse_xlsx(file_name: &str, bytes: &[u8]) -> Result<NormalizedDoc, ParseError> {
    validate_zip(bytes, "XLSX")?;
    let mut workbook = open_workbook_auto_from_rs(Cursor::new(bytes)).map_err(|_| {
        ParseError::new(
            "invalid_document",
            "Не удалось открыть таблицу. Проверьте, что файл сохранён в формате XLSX.",
        )
    })?;
    let sheet_names = workbook.sheet_names();
    let mut metadata = Metadata::default();
    metadata.sheets = sheet_names.clone();
    let mut builder = Builder::new();
    let mut combined_truncated = false;
    for name in &sheet_names {
        let range = match workbook.worksheet_range(name) {
            Ok(range) => range,
            Err(_) => {
                warn_once(
                    &mut builder.warnings,
                    &format!("Лист «{name}» не удалось прочитать."),
                );
                continue;
            }
        };
        let mut rows: Vec<Vec<String>> = Vec::new();
        for row in range.rows().take(MAX_TABLE_ROWS + 1) {
            if rows.len() >= MAX_TABLE_ROWS {
                combined_truncated = true;
                break;
            }
            let cells: Vec<String> = row
                .iter()
                .take(MAX_TABLE_COLS + 1)
                .map(|cell| {
                    let value = match cell {
                        Data::Empty => String::new(),
                        other => other.to_string(),
                    };
                    normalize_ws(&value)
                })
                .collect();
            if cells.is_empty() {
                continue;
            }
            rows.push(cells);
        }
        if rows.is_empty() {
            continue;
        }
        builder.add_sheet(name, rows);
    }
    if combined_truncated {
        builder.mark_truncated("Таблица обрезана: слишком много строк или столбцов.");
    }
    let title = metadata
        .sheets
        .first()
        .map(|name| truncate_title(name, 120))
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| file_title(file_name));
    Ok(builder.finish(file_name, "xlsx", &title, metadata))
}

// --------------------------------------------------------------- TESTS ----

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    fn parse_json(file_name: &str, bytes: &[u8]) -> serde_json::Value {
        serde_json::from_str(&parse_document_json(file_name, bytes)).unwrap()
    }

    fn zip_with(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut writer = ZipWriter::new(&mut buffer);
            let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            for (name, contents) in files {
                writer.start_file(*name, options).unwrap();
                writer.write_all(contents).unwrap();
            }
            writer.finish().unwrap();
        }
        buffer.into_inner()
    }

    #[test]
    fn parses_html_with_title_meta_lists_tables_and_sanitizes() {
        let html = r#"<!doctype html><html><head><title>Лендинг</title>
            <meta name="author" content="Иван"><style>p{color:red}</style></head>
            <body onload="evil()">
              <h1>О компании</h1>
              <p>Мы делаем <b>сайты</b>.</p>
              <ul><li>Быстро</li><li>Надёжно</li></ul>
              <table><tr><th>Услуга</th><th>Цена</th></tr><tr><td>Лендинг</td><td>50 000</td></tr></table>
              <script>alert('xss')</script>
              <p onclick="hack()">Контакты: <a href="https://example.com">сайт</a></p>
            </body></html>"#;
        let json = parse_json("landing.html", html.as_bytes());
        assert_eq!(json["ok"], true);
        let doc = &json["document"];
        assert_eq!(doc["format"], "html");
        assert_eq!(doc["title"], "Лендинг");
        assert_eq!(doc["sizeBytes"], html.len() as u64);
        assert_eq!(doc["sha256"].as_str().unwrap().len(), 64);
        assert_eq!(doc["metadata"]["author"], "Иван");
        let blocks = doc["blocks"].as_array().unwrap();
        assert_eq!(blocks[0]["kind"], "heading");
        assert_eq!(blocks[0]["text"], "О компании");
        assert_eq!(blocks[1]["kind"], "paragraph");
        assert_eq!(blocks[1]["text"], "Мы делаем сайты.");
        assert_eq!(blocks[2]["kind"], "list");
        assert_eq!(blocks[2]["items"][0], "Быстро");
        assert_eq!(blocks[3]["kind"], "table");
        assert_eq!(blocks[3]["rows"][1][0], "Лендинг");
        assert_eq!(blocks[3]["rows"][1][1], "50 000");
        let all = serde_json::to_string(doc).unwrap();
        assert!(!all.contains("alert('xss')"));
        assert!(!all.contains("p{color:red}"));
        assert!(!all.contains("evil()"));
        let warnings = doc["warnings"].as_array().unwrap();
        assert!(warnings.iter().any(|w| w.as_str().unwrap().contains("Удалены скрипты")));
        assert!(warnings.iter().any(|w| w.as_str().unwrap().contains("обработчики")));
    }

    #[test]
    fn rejects_broken_and_unsupported_files() {
        let bad_html = parse_json("bad.html", b"\x00\x01\x02binary");
        assert_eq!(bad_html["ok"], false);
        assert_eq!(bad_html["error"]["code"], "invalid_document");

        let bad_docx = parse_json("bad.docx", b"not a zip at all");
        assert_eq!(bad_docx["ok"], false);

        let macro_file = parse_json("macro.docm", b"PK\x03\x04");
        assert_eq!(macro_file["error"]["code"], "macro_not_supported");

        let legacy = parse_json("old.xls", b"anything");
        assert_eq!(legacy["error"]["code"], "legacy_format");

        let empty = parse_json("empty.docx", b"");
        assert_eq!(empty["error"]["code"], "empty_file");
    }

    #[test]
    fn rejects_oversized_file_and_deep_html() {
        let too_big = vec![0u8; MAX_FILE_BYTES + 1];
        let json = parse_json("big.html", &too_big);
        assert_eq!(json["error"]["code"], "file_too_large");

        let mut deep = String::from("<!doctype html><html><body>");
        for _ in 0..300 {
            deep.push_str("<div>");
        }
        deep.push_str("text");
        for _ in 0..300 {
            deep.push_str("</div>");
        }
        deep.push_str("</body></html>");
        let deep_json = parse_json("deep.html", deep.as_bytes());
        assert_eq!(deep_json["error"]["code"], "too_complex");
    }

    #[test]
    fn rejects_zip_bomb_until_limit() {
        // Declared and actual uncompressed size exceeds the per-entry cap.
        let payload = vec![0u8; (MAX_ZIP_ENTRY_BYTES as usize) + 1];
        let bomb = zip_with(&[("word/document.xml", &payload)]);
        let json = parse_json("bomb.docx", &bomb);
        assert_eq!(json["ok"], false);
        assert_eq!(json["error"]["code"], "too_complex");
    }

    #[test]
    fn parses_docx_headings_paragraphs_lists_tables_and_skips_deleted() {
        let document_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
 <w:body>
  <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Отчёт по рынку</w:t></w:r></w:p>
  <w:p><w:r><w:t>Первый абзац с </w:t></w:r><w:r><w:t>&amp; символом.</w:t></w:r></w:p>
  <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Пункт один</w:t></w:r></w:p>
  <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Пункт два</w:t></w:r></w:p>
  <w:p><w:r><w:t>Удалено:</w:t></w:r><w:del><w:r><w:t> секрет</w:t></w:r></w:del></w:p>
  <w:tbl>
    <w:tr><w:tc><w:p><w:r><w:t>Клиент</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Бюджет</w:t></w:r></w:p></w:tc></w:tr>
    <w:tr><w:tc><w:p><w:r><w:t>Ромашка</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>100 000</w:t></w:r></w:p></w:tc></w:tr>
  </w:tbl>
 </w:body>
</w:document>"#;
        let core_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
<dc:title>План запуска</dc:title><dc:creator>Мария</dc:creator><dcterms:created>2026-12-01T10:00:00Z</dcterms:created>
</cp:coreProperties>"#;
        let docx = zip_with(&[
            ("word/document.xml", document_xml.as_bytes()),
            ("docProps/core.xml", core_xml.as_bytes()),
        ]);
        let json = parse_json("plan.docx", &docx);
        assert_eq!(json["ok"], true, "{json}");
        let doc = &json["document"];
        assert_eq!(doc["format"], "docx");
        assert_eq!(doc["title"], "План запуска");
        assert_eq!(doc["metadata"]["author"], "Мария");
        assert_eq!(doc["metadata"]["createdAt"], "2026-12-01T10:00:00Z");
        let blocks = doc["blocks"].as_array().unwrap();
        assert_eq!(blocks[0]["kind"], "heading");
        assert_eq!(blocks[0]["level"], 1);
        assert_eq!(blocks[0]["text"], "Отчёт по рынку");
        assert_eq!(blocks[1]["kind"], "paragraph");
        assert_eq!(blocks[1]["text"], "Первый абзац с & символом.");
        assert_eq!(blocks[2]["kind"], "list");
        assert_eq!(blocks[2]["ordered"], false);
        assert_eq!(blocks[2]["items"].as_array().unwrap().len(), 2);
        assert_eq!(blocks[3]["kind"], "paragraph");
        assert_eq!(blocks[3]["text"], "Удалено:");
        assert_eq!(blocks[4]["kind"], "table");
        assert_eq!(blocks[4]["rows"][1][0], "Ромашка");
        assert!(!serde_json::to_string(doc).unwrap().contains("секрет"));
    }

    #[test]
    fn parses_xlsx_sheets_and_values() {
        let content_types = r#"<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>"#;
        let rels = r#"<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"#;
        let workbook = r#"<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Маркетинг" sheetId="1" r:id="rId1"/></sheets>
</workbook>"#;
        let workbook_rels = r#"<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>"#;
        let sheet = r#"<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="inlineStr"><is><t>Канал</t></is></c><c r="B1" t="inlineStr"><is><t>Бюджет</t></is></c></row>
<row r="2"><c r="A2" t="inlineStr"><is><t>SEO</t></is></c><c r="B2"><v>150000</v></c></row>
<row r="3"><c r="A3" t="inlineStr"><is><t>Контекст</t></is></c><c r="B3"><v>200000</v></c></row>
</sheetData></worksheet>"#;
        let xlsx = zip_with(&[
            ("[Content_Types].xml", content_types.as_bytes()),
            ("_rels/.rels", rels.as_bytes()),
            ("xl/workbook.xml", workbook.as_bytes()),
            ("xl/_rels/workbook.xml.rels", workbook_rels.as_bytes()),
            ("xl/worksheets/sheet1.xml", sheet.as_bytes()),
        ]);
        let json = parse_json("media.xlsx", &xlsx);
        assert_eq!(json["ok"], true, "{json}");
        let doc = &json["document"];
        assert_eq!(doc["format"], "xlsx");
        assert_eq!(doc["metadata"]["sheets"][0], "Маркетинг");
        let blocks = doc["blocks"].as_array().unwrap();
        assert_eq!(blocks[0]["kind"], "sheet");
        assert_eq!(blocks[0]["name"], "Маркетинг");
        assert_eq!(blocks[0]["rows"][0][0], "Канал");
        assert_eq!(blocks[0]["rows"][1][0], "SEO");
        assert_eq!(blocks[0]["rows"][1][1], "150000");
    }

    #[test]
    fn truncates_large_html_with_warning() {
        let mut html = String::from("<!doctype html><html><body>");
        for i in 0..4100 {
            html.push_str(&format!("<p>Абзац {i} с текстом.</p>"));
        }
        html.push_str("</body></html>");
        let json = parse_json("big.html", html.as_bytes());
        assert_eq!(json["ok"], true);
        let doc = &json["document"];
        assert_eq!(doc["truncated"], true);
        let blocks = doc["blocks"].as_array().unwrap();
        assert_eq!(blocks.len(), MAX_BLOCKS);
    }
}

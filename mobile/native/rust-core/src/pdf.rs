use std::collections::BTreeMap;

use ttf_parser::{Face, GlyphId};

use crate::export::{report_lines, ExportPayload, ReportLine};

const FONT_BYTES: &[u8] = include_bytes!("../assets/DejaVuSans.ttf");
const PAGE_WIDTH: f64 = 595.28;
const PAGE_HEIGHT: f64 = 841.89;
const MARGIN: f64 = 48.0;
const CONTENT_WIDTH: f64 = PAGE_WIDTH - MARGIN * 2.0;
const BODY_COLOR: &str = "0.11 0.10 0.09";
const MUTED_COLOR: &str = "0.42 0.40 0.38";
const ACCENT_COLOR: &str = "0.55 0.26 0.03";

pub fn render_pdf(payload: &ExportPayload) -> Result<Vec<u8>, String> {
    let face = Face::parse(FONT_BYTES, 0).map_err(|_| "Не удалось загрузить шрифт PDF")?;
    let mut builder = PdfBuilder::new(face);

    builder.draw_wrapped(&payload.display_title(), 20.0, BODY_COLOR, 0.0, 1.25, 4.0);
    let meta = payload.meta_line();
    if !meta.is_empty() {
        builder.draw_wrapped(&meta, 9.0, MUTED_COLOR, 0.0, 1.45, 12.0);
    }
    builder.horizontal_rule();

    for line in report_lines(&payload.body_text()) {
        match line {
            ReportLine::Heading { level, text } => {
                let size = match level {
                    1 => 15.0,
                    2 => 12.5,
                    _ => 11.5,
                };
                builder.draw_wrapped(&text, size, ACCENT_COLOR, 0.0, 1.35, 5.0);
            }
            ReportLine::Bullet(text) => {
                builder.draw_wrapped(&format!("• {text}"), 10.5, BODY_COLOR, 8.0, 1.45, 2.5);
            }
            ReportLine::Numbered { number, text } => {
                builder.draw_wrapped(
                    &format!("{number}. {text}"),
                    10.5,
                    BODY_COLOR,
                    8.0,
                    1.45,
                    2.5,
                );
            }
            ReportLine::Paragraph(text) => {
                builder.draw_wrapped(&text, 10.5, BODY_COLOR, 0.0, 1.5, 5.0);
            }
            ReportLine::Table(rows) => {
                for (row_index, row) in rows.iter().take(200).enumerate() {
                    let rendered = row.join("  ·  ");
                    let color = if row_index == 0 { BODY_COLOR } else { BODY_COLOR };
                    builder.draw_wrapped(&rendered, 8.5, color, 8.0, 1.45, 1.5);
                }
                builder.y -= 5.0;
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
        builder.ensure_space(28.0);
        builder.y -= 6.0;
        builder.draw_wrapped("Что проверить вручную", 12.5, ACCENT_COLOR, 0.0, 1.35, 5.0);
        for check in checks {
            builder.draw_wrapped(&format!("☐ {check}"), 10.0, BODY_COLOR, 8.0, 1.45, 2.0);
        }
    }

    builder.finish()
}

struct PdfBuilder<'a> {
    face: Face<'a>,
    units: f64,
    pages: Vec<String>,
    ops: String,
    y: f64,
    used: BTreeMap<u16, char>,
}

impl<'a> PdfBuilder<'a> {
    fn new(face: Face<'a>) -> Self {
        let units = face.units_per_em() as f64;
        Self {
            face,
            units,
            pages: Vec::new(),
            ops: String::new(),
            y: PAGE_HEIGHT - MARGIN,
            used: BTreeMap::new(),
        }
    }

    fn ensure_space(&mut self, height: f64) {
        if self.y - height < MARGIN + 20.0 {
            self.pages.push(std::mem::take(&mut self.ops));
            self.y = PAGE_HEIGHT - MARGIN;
        }
    }

    fn horizontal_rule(&mut self) {
        self.ensure_space(12.0);
        self.ops.push_str(&format!(
            "0.80 0.77 0.72 RG 0.6 w {margin:.2} {y1:.2} m {x2:.2} {y1:.2} l S\n",
            margin = MARGIN,
            y1 = self.y,
            x2 = PAGE_WIDTH - MARGIN
        ));
        self.y -= 14.0;
    }

    fn advance(&self, ch: char) -> f64 {
        let Some(glyph) = self.face.glyph_index(ch) else {
            return 0.0;
        };
        self.face
            .glyph_hor_advance(glyph)
            .map(|value| value as f64 / self.units)
            .unwrap_or(0.5)
    }

    fn char_width(&self, ch: char, size: f64) -> f64 {
        self.advance(ch) * size
    }

    fn measure(&self, text: &str, size: f64) -> f64 {
        text.chars().map(|ch| self.char_width(ch, size)).sum()
    }

    fn wrap_text(&self, text: &str, size: f64, max_width: f64) -> Vec<String> {
        let mut lines: Vec<String> = Vec::new();
        let mut current = String::new();
        let mut current_width = 0.0;
        let space_width = self.char_width(' ', size);

        for word in text.split_whitespace() {
            let word_width = self.measure(word, size);
            if current.is_empty() {
                if word_width <= max_width {
                    current.push_str(word);
                    current_width = word_width;
                } else {
                    let (tail, tail_width) =
                        self.break_long_word(word, size, max_width, &mut lines);
                    current = tail;
                    current_width = tail_width;
                }
            } else if current_width + space_width + word_width <= max_width {
                current.push(' ');
                current.push_str(word);
                current_width += space_width + word_width;
            } else {
                lines.push(std::mem::take(&mut current));
                if word_width <= max_width {
                    current.push_str(word);
                    current_width = word_width;
                } else {
                    let (tail, tail_width) =
                        self.break_long_word(word, size, max_width, &mut lines);
                    current = tail;
                    current_width = tail_width;
                }
            }
        }
        if !current.is_empty() {
            lines.push(current);
        }
        if lines.is_empty() {
            lines.push(String::new());
        }
        lines
    }

    fn break_long_word(
        &self,
        word: &str,
        size: f64,
        max_width: f64,
        lines: &mut Vec<String>,
    ) -> (String, f64) {
        let mut chunk = String::new();
        let mut chunk_width = 0.0;
        for ch in word.chars() {
            let width = self.char_width(ch, size);
            if chunk_width + width > max_width && !chunk.is_empty() {
                lines.push(std::mem::take(&mut chunk));
                chunk_width = 0.0;
            }
            chunk.push(ch);
            chunk_width += width;
        }
        (chunk, chunk_width)
    }

    fn encode_text(&mut self, text: &str) -> String {
        let mut hex = String::with_capacity(text.len() * 4);
        let fallback = self.face.glyph_index('?').map(|glyph| glyph.0).unwrap_or(0);
        for ch in text.chars() {
            let glyph_id = match self.face.glyph_index(ch) {
                Some(glyph) => {
                    self.used.entry(glyph.0).or_insert(ch);
                    glyph.0
                }
                None => {
                    self.used.entry(fallback).or_insert('?');
                    fallback
                }
            };
            hex.push_str(&format!("{glyph_id:04X}"));
        }
        hex
    }

    fn draw_wrapped(
        &mut self,
        text: &str,
        size: f64,
        color: &str,
        x_offset: f64,
        leading: f64,
        space_after: f64,
    ) {
        let max_width = (CONTENT_WIDTH - x_offset).max(40.0);
        let lines = self.wrap_text(text, size, max_width);
        let line_height = size * leading;
        for line in lines {
            self.ensure_space(line_height);
            if !line.is_empty() {
                let hex = self.encode_text(&line);
                let x = MARGIN + x_offset;
                self.ops.push_str(&format!(
                    "BT /F1 {size:.2} Tf {color} rg 1 0 0 1 {x:.2} {y:.2} Tm <{hex}> Tj ET\n",
                    y = self.y
                ));
            }
            self.y -= line_height;
        }
        self.y -= space_after;
    }

    fn add_footers(&mut self) {
        let total = self.pages.len();
        let mut footers: Vec<(String, f64)> = Vec::with_capacity(total);
        for index in 0..total {
            let label = format!("стр. {} / {}", index + 1, total);
            let hex = self.encode_text(&label);
            let width = self.measure(&label, 8.0);
            footers.push((hex, width));
        }
        for (index, page) in self.pages.iter_mut().enumerate() {
            let (hex, width) = &footers[index];
            let x = (PAGE_WIDTH - width) / 2.0;
            page.push_str(&format!(
                "BT /F1 8.00 Tf {MUTED_COLOR} rg 1 0 0 1 {x:.2} 24.00 Tm <{hex}> Tj ET\n"
            ));
        }
    }

    fn finish(mut self) -> Result<Vec<u8>, String> {
        if self.pages.is_empty() && !self.ops.is_empty() {
            self.pages.push(std::mem::take(&mut self.ops));
        }
        if self.pages.is_empty() {
            self.pages.push(String::new());
        }
        self.add_footers();

        let page_count = self.pages.len();
        let total_objects = 7 + page_count * 2;
        let mut objects: Vec<Vec<u8>> = vec![Vec::new(); total_objects + 1];

        objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>".to_vec();

        let kids = (0..page_count)
            .map(|index| format!("{} 0 R", 8 + index * 2))
            .collect::<Vec<_>>()
            .join(" ");
        objects[2] = format!("<< /Type /Pages /Kids [ {kids} ] /Count {page_count} >>").into_bytes();

        objects[3] = b"<< /Type /Font /Subtype /Type0 /BaseFont /DejaVuSans /Encoding /Identity-H /DescendantFonts [ 4 0 R ] /ToUnicode 7 0 R >>".to_vec();

        let mut widths = String::from("[");
        for glyph_id in self.used.keys() {
            let advance = self
                .face
                .glyph_hor_advance(GlyphId(*glyph_id))
                .map(|value| value as f64)
                .unwrap_or(self.units / 2.0);
            let width = (advance * 1000.0 / self.units).round() as i64;
            widths.push_str(&format!("{glyph_id} [{width}] "));
        }
        widths.push(']');
        objects[4] = format!(
            "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /DejaVuSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /W {widths} /DW 600 /CIDToGIDMap /Identity >>"
        )
        .into_bytes();

        let scale = 1000.0 / self.units;
        let bbox = self.face.global_bounding_box();
        let ascent = self.face.ascender() as f64 * scale;
        let descent = self.face.descender() as f64 * scale;
        let cap_height = self
            .face
            .capital_height()
            .map(|value| value as f64 * scale)
            .unwrap_or(ascent);
        let bbox_values = [
            bbox.x_min as f64 * scale,
            bbox.y_min as f64 * scale,
            bbox.x_max as f64 * scale,
            bbox.y_max as f64 * scale,
        ];
        objects[5] = format!(
            "<< /Type /FontDescriptor /FontName /DejaVuSans /Flags 32 /FontBBox [ {:.0} {:.0} {:.0} {:.0} ] /ItalicAngle 0 /Ascent {ascent:.0} /Descent {descent:.0} /CapHeight {cap_height:.0} /StemV 80 /MissingWidth 600 /FontFile2 6 0 R >>",
            bbox_values[0], bbox_values[1], bbox_values[2], bbox_values[3]
        )
        .into_bytes();

        objects[6] = stream_object(FONT_BYTES);
        objects[7] = stream_object(build_to_unicode(&self.used).as_bytes());

        for (index, content) in self.pages.iter().enumerate() {
            let page_object = 8 + index * 2;
            let content_object = page_object + 1;
            objects[page_object] = format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 {PAGE_WIDTH:.2} {PAGE_HEIGHT:.2} ] /Resources << /Font << /F1 3 0 R >> >> /Contents {content_object} 0 R >>"
            )
            .into_bytes();
            objects[content_object] = stream_object(content.as_bytes());
        }

        let mut out: Vec<u8> = Vec::new();
        out.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
        let mut offsets: Vec<usize> = vec![0; total_objects + 1];
        for object_index in 1..=total_objects {
            offsets[object_index] = out.len();
            out.extend_from_slice(format!("{object_index} 0 obj\n").as_bytes());
            out.extend_from_slice(&objects[object_index]);
            out.extend_from_slice(b"\nendobj\n");
        }
        let xref_offset = out.len();
        out.extend_from_slice(format!("xref\n0 {}\n", total_objects + 1).as_bytes());
        out.extend_from_slice(b"0000000000 65535 f \n");
        for object_index in 1..=total_objects {
            out.extend_from_slice(format!("{:010} 00000 n \n", offsets[object_index]).as_bytes());
        }
        out.extend_from_slice(
            format!(
                "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
                total_objects + 1,
                xref_offset
            )
            .as_bytes(),
        );
        Ok(out)
    }
}

fn stream_object(data: &[u8]) -> Vec<u8> {
    let mut out = format!("<< /Length {} >>\nstream\n", data.len()).into_bytes();
    out.extend_from_slice(data);
    out.extend_from_slice(b"\nendstream");
    out
}

fn unicode_hex(ch: char) -> String {
    let mut units = [0u16; 2];
    let encoded = ch.encode_utf16(&mut units);
    encoded.iter().map(|unit| format!("{unit:04X}")).collect()
}

fn build_to_unicode(used: &BTreeMap<u16, char>) -> String {
    let mut cmap = String::from(
        "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n",
    );
    let entries: Vec<(&u16, &char)> = used.iter().collect();
    for chunk in entries.chunks(100) {
        cmap.push_str(&format!("{} beginbfchar\n", chunk.len()));
        for (glyph_id, ch) in chunk {
            cmap.push_str(&format!("<{glyph_id:04X}> <{}>\n", unicode_hex(**ch)));
        }
        cmap.push_str("endbfchar\n");
    }
    cmap.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
    cmap
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_pdf_with_cyrillic_font() {
        let payload = ExportPayload {
            title: "Отчёт по проекту".to_string(),
            client: Some("Кофейня".to_string()),
            kind: Some("SMM".to_string()),
            created_at: None,
            text: String::new(),
            full_text: Some(
                "# План\n\n- Первый пункт с кириллицей\n- Второй пункт\n\n## Проверка\nГотово."
                    .to_string(),
            ),
            manual_checks: vec!["Проверить адрес".to_string()],
            html: None,
            document: None,
        };
        let bytes = render_pdf(&payload).unwrap();
        assert!(bytes.starts_with(b"%PDF-1.4"));
        assert!(bytes.ends_with(b"%%EOF\n"));
        assert!(String::from_utf8_lossy(&bytes).contains("/FontFile2"));
        assert!(String::from_utf8_lossy(&bytes).contains("/ToUnicode"));
        assert!(String::from_utf8_lossy(&bytes).contains("beginbfchar"));
    }
}

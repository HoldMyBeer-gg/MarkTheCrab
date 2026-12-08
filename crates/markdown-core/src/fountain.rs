//! Fountain screenplays rendered to the same sanitized HTML shape as the
//! markdown renderer: blocks carrying `fountain-*` classes inside one
//! `<div class="fountain">`, each preceded by a source-line anchor.
//!
//! Syntax reference: <https://fountain.io/syntax>

use crate::render::{RenderedDocument, html_escape, sanitize_html};

/// Render a Fountain screenplay to sanitized HTML. Notes, boneyard, sections
/// and synopses are writing aids and are left out, as they are in print.
pub fn render_fountain(input: &str) -> RenderedDocument {
    let lines = visible_lines(input);
    let (title_page, body_start) = parse_title_page(&lines);
    let elements = parse_body(&lines[body_start..]);

    let mut html = String::from("<div class=\"fountain\">");
    if let Some(title_page) = title_page {
        html.push_str(&title_page);
    }
    let mut i = 0;
    while i < elements.len() {
        let dual = matches!(
            (&elements[i], elements.get(i + 1)),
            (
                Element::Dialogue { .. },
                Some(Element::Dialogue { dual: true, .. })
            )
        );
        html.push_str(&anchor(elements[i].line()));
        if dual {
            html.push_str("<div class=\"fountain-dual\">");
            push_element(&mut html, &elements[i]);
            push_element(&mut html, &elements[i + 1]);
            html.push_str("</div>");
            i += 2;
        } else {
            push_element(&mut html, &elements[i]);
            i += 1;
        }
    }
    html.push_str("</div>");

    RenderedDocument {
        html: sanitize_html(&html),
        css: String::new(),
    }
}

struct Line {
    /// Zero-based line number in the source, for scroll sync.
    no: usize,
    text: String,
}

impl Line {
    fn is_blank(&self) -> bool {
        self.text.trim().is_empty()
    }
}

/// The script's lines with boneyard (`/* */`) and notes (`[[ ]]`) removed.
/// A line emptied by that removal is dropped rather than kept as a blank
/// line, so a note on its own line doesn't split the paragraph around it.
fn visible_lines(input: &str) -> Vec<Line> {
    let input = input.strip_prefix('\u{feff}').unwrap_or(input);
    let input = input.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines = Vec::new();
    let mut in_boneyard = false;
    let mut in_note = false;
    for (no, raw) in input.split('\n').enumerate() {
        // A note can't hold an empty line, so one left open ends there
        // instead of swallowing the rest of the script.
        if raw.is_empty() {
            in_note = false;
        }
        let mut removed = in_boneyard || in_note;
        let mut text = String::new();
        let mut rest = raw;
        while !rest.is_empty() {
            if in_boneyard || in_note {
                let close = if in_boneyard { "*/" } else { "]]" };
                match rest.find(close) {
                    Some(i) => {
                        rest = &rest[i + close.len()..];
                        in_boneyard = false;
                        in_note = false;
                    }
                    None => rest = "",
                }
                continue;
            }
            let boneyard = rest.find("/*");
            let note = rest.find("[[");
            let Some(start) = [boneyard, note].into_iter().flatten().min() else {
                text.push_str(rest);
                break;
            };
            text.push_str(&rest[..start]);
            rest = &rest[start + 2..];
            in_boneyard = boneyard == Some(start);
            in_note = !in_boneyard;
            removed = true;
        }
        if removed && text.trim().is_empty() {
            continue;
        }
        lines.push(Line { no, text });
    }
    lines
}

/// Title page keys and the class each is rendered with. The first line of
/// the script must use one of these for a title page to be recognised, so a
/// script that merely opens with `Name: text` is left alone.
const TITLE_KEYS: [(&str, &str); 11] = [
    ("title", "fountain-title"),
    ("credit", "fountain-credit"),
    ("author", "fountain-author"),
    ("authors", "fountain-author"),
    ("source", "fountain-source"),
    ("notes", "fountain-notes"),
    ("draft date", "fountain-draft-date"),
    ("date", "fountain-draft-date"),
    ("contact", "fountain-contact"),
    ("copyright", "fountain-copyright"),
    ("revision", "fountain-revision"),
];

/// Classes that sit in the centred block of the title page; the rest go in
/// the block at the foot of the page.
const TITLE_MAIN: [&str; 4] = [
    "fountain-title",
    "fountain-credit",
    "fountain-author",
    "fountain-source",
];

fn title_class(key: &str) -> Option<&'static str> {
    let key = key.trim().to_lowercase();
    TITLE_KEYS
        .iter()
        .find(|(name, _)| *name == key)
        .map(|(_, class)| *class)
}

/// `key: value` at the start of a line, with the value trimmed.
fn key_value(line: &str) -> Option<(&str, &str)> {
    if line.starts_with(char::is_whitespace) {
        return None;
    }
    let (key, value) = line.split_once(':')?;
    (!key.trim().is_empty()).then_some((key, value.trim()))
}

/// The title page HTML, if the script opens with one, and the index of the
/// first body line.
fn parse_title_page(lines: &[Line]) -> (Option<String>, usize) {
    let opens_with_known_key = lines
        .first()
        .and_then(|l| key_value(&l.text))
        .is_some_and(|(key, _)| title_class(key).is_some());
    if !opens_with_known_key {
        return (None, 0);
    }

    // Unknown keys are parsed, so their indented values stay out of the
    // script, but they aren't rendered.
    let mut entries: Vec<(Option<&'static str>, Vec<String>)> = Vec::new();
    let mut end = 0;
    for line in lines {
        if line.is_blank() {
            break;
        }
        end += 1;
        match key_value(&line.text) {
            Some((key, value)) => {
                let values = if value.is_empty() {
                    Vec::new()
                } else {
                    vec![value.to_string()]
                };
                entries.push((title_class(key), values));
            }
            None => {
                if let Some((_, values)) = entries.last_mut() {
                    values.push(line.text.trim().to_string());
                }
            }
        }
    }

    let mut main = String::new();
    let mut info = String::new();
    for (class, values) in &entries {
        let Some(class) = class else { continue };
        if values.is_empty() {
            continue;
        }
        let target = if TITLE_MAIN.contains(class) {
            &mut main
        } else {
            &mut info
        };
        target.push_str(&format!("<p class=\"{class}\">{}</p>", join_lines(values)));
    }
    if main.is_empty() && info.is_empty() {
        return (None, end);
    }
    let mut html = anchor(lines[0].no);
    html.push_str("<div class=\"fountain-title-page\">");
    if !main.is_empty() {
        html.push_str(&format!("<div class=\"fountain-title-main\">{main}</div>"));
    }
    if !info.is_empty() {
        html.push_str(&format!("<div class=\"fountain-title-info\">{info}</div>"));
    }
    html.push_str("</div>");
    (Some(html), end)
}

enum Part {
    Parenthetical(String),
    Speech(Vec<String>),
}

enum Element {
    SceneHeading {
        line: usize,
        text: String,
        number: Option<String>,
    },
    Action {
        line: usize,
        lines: Vec<String>,
    },
    Centered {
        line: usize,
        lines: Vec<String>,
    },
    Lyric {
        line: usize,
        lines: Vec<String>,
    },
    Dialogue {
        line: usize,
        character: String,
        dual: bool,
        parts: Vec<Part>,
    },
    Transition {
        line: usize,
        text: String,
    },
    PageBreak {
        line: usize,
    },
}

impl Element {
    fn line(&self) -> usize {
        match self {
            Element::SceneHeading { line, .. }
            | Element::Action { line, .. }
            | Element::Centered { line, .. }
            | Element::Lyric { line, .. }
            | Element::Dialogue { line, .. }
            | Element::Transition { line, .. }
            | Element::PageBreak { line } => *line,
        }
    }
}

/// Consecutive lines of one kind that render as a single paragraph.
#[derive(Clone, Copy, PartialEq)]
enum RunKind {
    Action,
    Centered,
    Lyric,
}

struct Run {
    kind: RunKind,
    line: usize,
    lines: Vec<String>,
}

fn flush(run: &mut Option<Run>, elements: &mut Vec<Element>) {
    let Some(Run { kind, line, lines }) = run.take() else {
        return;
    };
    elements.push(match kind {
        RunKind::Action => Element::Action { line, lines },
        RunKind::Centered => Element::Centered { line, lines },
        RunKind::Lyric => Element::Lyric { line, lines },
    });
}

fn extend(
    run: &mut Option<Run>,
    elements: &mut Vec<Element>,
    kind: RunKind,
    line: usize,
    text: String,
) {
    if run.as_ref().is_some_and(|r| r.kind != kind) {
        flush(run, elements);
    }
    run.get_or_insert_with(|| Run {
        kind,
        line,
        lines: Vec::new(),
    })
    .lines
    .push(text);
}

fn parse_body(lines: &[Line]) -> Vec<Element> {
    let mut elements = Vec::new();
    let mut run: Option<Run> = None;
    let mut prev_blank = true;
    let mut i = 0;
    while i < lines.len() {
        let line = &lines[i];
        let t = line.text.trim();
        if t.is_empty() {
            flush(&mut run, &mut elements);
            prev_blank = true;
            i += 1;
            continue;
        }
        let next_blank = lines.get(i + 1).is_none_or(Line::is_blank);
        i += 1;

        if t.len() >= 3 && t.chars().all(|c| c == '=') {
            flush(&mut run, &mut elements);
            elements.push(Element::PageBreak { line: line.no });
            prev_blank = true;
            continue;
        }
        // Sections and synopses organise the draft; they don't print and
        // don't count as text between a blank line and what follows.
        if t.starts_with('#') || t.starts_with('=') {
            continue;
        }

        let forced_heading = t
            .strip_prefix('.')
            .filter(|rest| rest.starts_with(char::is_alphanumeric));
        if let Some(text) = forced_heading.or((prev_blank && is_scene_heading(t)).then_some(t)) {
            flush(&mut run, &mut elements);
            let (text, number) = split_scene_number(text);
            elements.push(Element::SceneHeading {
                line: line.no,
                text: text.to_string(),
                number: number.map(str::to_string),
            });
        } else if let Some(text) = line.text.trim_start().strip_prefix('!') {
            let indent = &line.text[..line.text.len() - line.text.trim_start().len()];
            let text = expand_tabs(&format!("{indent}{}", text.trim_end()));
            extend(&mut run, &mut elements, RunKind::Action, line.no, text);
        } else if let Some(text) = t.strip_prefix('~') {
            let text = text.trim().to_string();
            extend(&mut run, &mut elements, RunKind::Lyric, line.no, text);
        } else if let Some(text) = t.strip_prefix('>') {
            match text.strip_suffix('<') {
                Some(centered) => {
                    let text = centered.trim().to_string();
                    extend(&mut run, &mut elements, RunKind::Centered, line.no, text);
                }
                None => {
                    flush(&mut run, &mut elements);
                    elements.push(Element::Transition {
                        line: line.no,
                        text: text.trim().to_string(),
                    });
                }
            }
        } else if prev_blank && next_blank && is_transition(t) {
            flush(&mut run, &mut elements);
            elements.push(Element::Transition {
                line: line.no,
                text: t.to_string(),
            });
        } else if let Some((character, dual)) = t.strip_prefix('@').map(split_dual).or_else(|| {
            (prev_blank && !next_blank)
                .then(|| character_cue(t))
                .flatten()
        }) {
            flush(&mut run, &mut elements);
            let (parts, consumed) = parse_speech(&lines[i..]);
            i += consumed;
            elements.push(Element::Dialogue {
                line: line.no,
                character: character.to_string(),
                dual,
                parts,
            });
        } else {
            let text = expand_tabs(line.text.trim_end());
            extend(&mut run, &mut elements, RunKind::Action, line.no, text);
        }
        prev_blank = false;
    }
    flush(&mut run, &mut elements);
    elements
}

/// The lines under a character cue, up to the blank line that ends them, and
/// how many lines that was. A line holding only two or more spaces is a
/// blank line inside the speech.
fn parse_speech(lines: &[Line]) -> (Vec<Part>, usize) {
    let mut parts: Vec<Part> = Vec::new();
    let mut consumed = 0;
    for line in lines {
        let t = line.text.trim();
        if t.is_empty() && line.text.chars().count() < 2 {
            break;
        }
        consumed += 1;
        if t.starts_with('(') && t.ends_with(')') {
            parts.push(Part::Parenthetical(t.to_string()));
        } else if let Some(Part::Speech(speech)) = parts.last_mut() {
            speech.push(t.to_string());
        } else {
            parts.push(Part::Speech(vec![t.to_string()]));
        }
    }
    (parts, consumed)
}

/// The spec also asks for a blank line after a scene heading. Without one
/// the line would read as a character cue, so the prefix alone decides.
fn is_scene_heading(t: &str) -> bool {
    let upper = t.to_ascii_uppercase();
    ["INT./EXT", "INT/EXT", "INT", "EXT", "EST", "I/E"]
        .iter()
        .any(|prefix| {
            upper
                .strip_prefix(prefix)
                .is_some_and(|rest| rest.starts_with('.') || rest.starts_with(' '))
        })
}

/// `INT. HOUSE - DAY #12A#` is the heading `INT. HOUSE - DAY`, scene `12A`.
fn split_scene_number(t: &str) -> (&str, Option<&str>) {
    if let Some(body) = t.strip_suffix('#')
        && let Some(i) = body.rfind('#')
    {
        let number = &body[i + 1..];
        let valid = !number.is_empty()
            && number
                .chars()
                .all(|c| c.is_alphanumeric() || c == '-' || c == '.');
        if valid {
            return (body[..i].trim_end(), Some(number));
        }
    }
    (t, None)
}

fn is_transition(t: &str) -> bool {
    t.ends_with("TO:") && !t.chars().any(char::is_lowercase)
}

/// A trailing caret marks the second half of dual dialogue.
fn split_dual(t: &str) -> (&str, bool) {
    match t.trim().strip_suffix('^') {
        Some(name) => (name.trim_end(), true),
        None => (t.trim(), false),
    }
}

/// An uppercase line with at least one letter. A parenthesised extension
/// such as `(on the radio)` may use any case.
fn character_cue(t: &str) -> Option<(&str, bool)> {
    let (cue, dual) = split_dual(t);
    let name = cue.split('(').next().unwrap_or("");
    let uppercase = name.chars().any(char::is_alphabetic) && !name.chars().any(char::is_lowercase);
    uppercase.then_some((cue, dual))
}

fn expand_tabs(text: &str) -> String {
    text.replace('\t', "    ")
}

fn anchor(line: usize) -> String {
    format!("<a class=\"src-line\" data-src-line=\"{line}\"></a>")
}

fn push_element(html: &mut String, element: &Element) {
    match element {
        Element::SceneHeading { text, number, .. } => {
            html.push_str("<p class=\"fountain-scene-heading\">");
            if let Some(number) = number {
                html.push_str(&format!(
                    "<span class=\"fountain-scene-number\">{}</span>",
                    html_escape(number)
                ));
            }
            html.push_str(&inline(text));
            html.push_str("</p>");
        }
        Element::Action { lines, .. } => push_paragraph(html, "fountain-action", lines),
        Element::Centered { lines, .. } => push_paragraph(html, "fountain-centered", lines),
        Element::Lyric { lines, .. } => push_paragraph(html, "fountain-lyric", lines),
        Element::Dialogue {
            character, parts, ..
        } => {
            html.push_str("<div class=\"fountain-dialogue-block\">");
            html.push_str(&format!(
                "<p class=\"fountain-character\">{}</p>",
                inline(character)
            ));
            for part in parts {
                match part {
                    Part::Parenthetical(text) => html.push_str(&format!(
                        "<p class=\"fountain-parenthetical\">{}</p>",
                        inline(text)
                    )),
                    Part::Speech(lines) => push_paragraph(html, "fountain-dialogue", lines),
                }
            }
            html.push_str("</div>");
        }
        Element::Transition { text, .. } => {
            html.push_str(&format!(
                "<p class=\"fountain-transition\">{}</p>",
                inline(text)
            ));
        }
        Element::PageBreak { .. } => html.push_str("<div class=\"fountain-page-break\"></div>"),
    }
}

fn push_paragraph(html: &mut String, class: &str, lines: &[String]) {
    html.push_str(&format!("<p class=\"{class}\">{}</p>", join_lines(lines)));
}

/// Emphasis never crosses a line break, so each line is marked up alone.
fn join_lines(lines: &[String]) -> String {
    lines
        .iter()
        .map(|line| inline(line))
        .collect::<Vec<_>>()
        .join("<br>")
}

// Stand-ins for `\*` and `\_` while emphasis is matched. Private Use Area,
// like the sentinels in render.rs.
const ESCAPED_STAR: &str = "\u{E010}";
const ESCAPED_UNDERSCORE: &str = "\u{E011}";

/// Escape `text` for HTML and apply `*italic*`, `**bold**`,
/// `***bold italic***` and `_underline_`.
fn inline(text: &str) -> String {
    let masked = text
        .replace("\\*", ESCAPED_STAR)
        .replace("\\_", ESCAPED_UNDERSCORE);
    let s = html_escape(&masked);
    let s = wrap_pairs(&s, "***", "<strong><em>", "</em></strong>", false);
    let s = wrap_pairs(&s, "**", "<strong>", "</strong>", false);
    let s = wrap_pairs(&s, "*", "<em>", "</em>", false);
    let s = wrap_pairs(&s, "_", "<u>", "</u>", true);
    s.replace(ESCAPED_STAR, "*")
        .replace(ESCAPED_UNDERSCORE, "_")
}

/// Wrap each `delim … delim` pair in `open`/`close`. The text between must
/// be non-empty and neither start nor end with whitespace. `word_bounded`
/// also keeps a delimiter inside a word, as in `snake_case`, literal.
fn wrap_pairs(s: &str, delim: &str, open: &str, close: &str, word_bounded: bool) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find(delim) {
        let after = &rest[i + delim.len()..];
        let before = rest[..i].chars().next_back().or(out.chars().next_back());
        let opens = after.chars().next().is_some_and(|c| !c.is_whitespace())
            && !(word_bounded && before.is_some_and(char::is_alphanumeric));
        let end = opens
            .then(|| {
                after.match_indices(delim).map(|(j, _)| j).find(|&j| {
                    let content = &after[..j];
                    let follows = after[j + delim.len()..].chars().next();
                    !content.is_empty()
                        && !content.ends_with(char::is_whitespace)
                        && !(word_bounded && follows.is_some_and(char::is_alphanumeric))
                })
            })
            .flatten();
        match end {
            Some(j) => {
                out.push_str(&rest[..i]);
                out.push_str(open);
                out.push_str(&after[..j]);
                out.push_str(close);
                rest = &after[j + delim.len()..];
            }
            // Whether a delimiter can close doesn't depend on which one
            // opened, so if this opener found no closer, no later one will.
            // Stopping here keeps a line of unmatched markers linear.
            None if opens => break,
            None => {
                out.push_str(&rest[..i + delim.len()]);
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn html(input: &str) -> String {
        render_fountain(input).html
    }

    /// The rendered HTML with the scroll-sync anchors removed, so tests can
    /// match on neighbouring elements.
    fn body(input: &str) -> String {
        let html = html(input);
        let mut out = String::new();
        let mut rest = html.as_str();
        while let Some(i) = rest.find("<a class=\"src-line\"") {
            out.push_str(&rest[..i]);
            let after = &rest[i..];
            let end = after.find("</a>").expect("anchor closes") + "</a>".len();
            rest = &after[end..];
        }
        out.push_str(rest);
        out
    }

    fn marker_lines(input: &str) -> Vec<usize> {
        let html = html(input);
        html.match_indices("data-src-line=\"")
            .map(|(i, m)| {
                let rest = &html[i + m.len()..];
                rest[..rest.find('"').unwrap()].parse().unwrap()
            })
            .collect()
    }

    #[test]
    fn output_is_wrapped_in_one_fountain_container() {
        let out = body("Rain.");
        assert!(out.starts_with("<div class=\"fountain\">"), "{out}");
        assert!(out.ends_with("</div>"), "{out}");
    }

    #[test]
    fn scene_heading_then_action() {
        let out = body("INT. DINER - NIGHT\n\nRain streaks the window.");
        assert!(
            out.contains("<p class=\"fountain-scene-heading\">INT. DINER - NIGHT</p>"),
            "{out}"
        );
        assert!(
            out.contains("<p class=\"fountain-action\">Rain streaks the window.</p>"),
            "{out}"
        );
    }

    #[test]
    fn scene_heading_prefixes_are_case_insensitive() {
        for heading in [
            "EXT. ROAD - DAY",
            "int. kitchen",
            "EST. CITY SKYLINE",
            "INT./EXT. CAR - MOVING",
            "INT/EXT CAR",
            "I/E. TRUCK CAB",
            "EXT PARKING LOT",
        ] {
            let out = body(&format!("{heading}\n\nAction."));
            assert!(
                out.contains(&format!(
                    "<p class=\"fountain-scene-heading\">{heading}</p>"
                )),
                "{heading}: {out}"
            );
        }
    }

    #[test]
    fn a_word_that_only_starts_like_a_prefix_is_not_a_scene_heading() {
        let out = body("Interior decorating is hard.\n\nExtra cheese.");
        assert!(!out.contains("fountain-scene-heading"), "{out}");
    }

    #[test]
    fn a_scene_heading_needs_a_blank_line_before_it() {
        let out = body("He reads the sign.\nEXT. NOWHERE\n\nDone.");
        assert!(!out.contains("fountain-scene-heading"), "{out}");
    }

    #[test]
    fn a_leading_period_forces_a_scene_heading() {
        let out = body(".THE VOID\n\nNothing.");
        assert!(
            out.contains("<p class=\"fountain-scene-heading\">THE VOID</p>"),
            "{out}"
        );
    }

    #[test]
    fn an_ellipsis_is_not_a_forced_scene_heading() {
        let out = body("...and then silence.");
        assert!(!out.contains("fountain-scene-heading"), "{out}");
        assert!(out.contains("...and then silence."), "{out}");
    }

    #[test]
    fn scene_numbers_are_lifted_out_of_the_heading() {
        let out = body("INT. HOUSE - DAY #12A#\n\nQuiet.");
        assert!(
            out.contains(
                "<p class=\"fountain-scene-heading\"><span class=\"fountain-scene-number\">12A</span>INT. HOUSE - DAY</p>"
            ),
            "{out}"
        );
    }

    #[test]
    fn character_and_dialogue_form_one_block() {
        let out = body("MARA\nYou kept the receipt?");
        assert!(
            out.contains(
                "<div class=\"fountain-dialogue-block\"><p class=\"fountain-character\">MARA</p><p class=\"fountain-dialogue\">You kept the receipt?</p></div>"
            ),
            "{out}"
        );
    }

    #[test]
    fn dialogue_keeps_its_line_breaks() {
        let out = body("DEAN\nIt's in the drawer.\nEverything is in the drawer.");
        assert!(
            out.contains(
                "<p class=\"fountain-dialogue\">It's in the drawer.<br>Everything is in the drawer.</p>"
            ) || out.contains(
                "<p class=\"fountain-dialogue\">It&#39;s in the drawer.<br>Everything is in the drawer.</p>"
            ),
            "{out}"
        );
    }

    #[test]
    fn parentheticals_split_a_speech() {
        let out = body("MARA\n(setting the box down)\nNo.\n(beat)\nNot until you open it.");
        assert!(
            out.contains(
                "<p class=\"fountain-character\">MARA</p><p class=\"fountain-parenthetical\">(setting the box down)</p><p class=\"fountain-dialogue\">No.</p><p class=\"fountain-parenthetical\">(beat)</p><p class=\"fountain-dialogue\">Not until you open it.</p>"
            ),
            "{out}"
        );
    }

    #[test]
    fn character_extensions_may_be_mixed_case() {
        let out = body("HANS (on the radio)\nWhat was it you said?");
        assert!(
            out.contains("<p class=\"fountain-character\">HANS (on the radio)</p>"),
            "{out}"
        );
    }

    #[test]
    fn a_character_name_needs_a_letter() {
        let out = body("23\nSkidoo.");
        assert!(!out.contains("fountain-character"), "{out}");
    }

    #[test]
    fn an_uppercase_line_followed_by_a_blank_line_is_action() {
        let out = body("BANG\n\nThe door flies open.");
        assert!(!out.contains("fountain-character"), "{out}");
        assert!(
            out.contains("<p class=\"fountain-action\">BANG</p>"),
            "{out}"
        );
    }

    #[test]
    fn an_uppercase_line_inside_a_paragraph_is_action() {
        let out = body("He turns.\nSMASH\nGlass everywhere.");
        assert!(!out.contains("fountain-character"), "{out}");
    }

    #[test]
    fn an_at_sign_forces_a_character_and_keeps_its_case() {
        let out = body("@McCLANE\nYippee ki-yay.");
        assert!(
            out.contains("<p class=\"fountain-character\">McCLANE</p>"),
            "{out}"
        );
    }

    #[test]
    fn an_exclamation_mark_forces_action() {
        let out = body("!SCANNING THE AISLES...\nWhere is that pit boss?");
        assert!(!out.contains("fountain-character"), "{out}");
        assert!(
            out.contains(
                "<p class=\"fountain-action\">SCANNING THE AISLES...<br>Where is that pit boss?</p>"
            ),
            "{out}"
        );
    }

    #[test]
    fn two_spaces_keep_a_blank_line_inside_a_speech() {
        let out = body("DEALER\nTen.\n  \nFour.\n\nHe wins.");
        assert!(
            out.contains("<p class=\"fountain-dialogue\">Ten.<br><br>Four.</p>"),
            "{out}"
        );
        assert!(
            out.contains("<p class=\"fountain-action\">He wins.</p>"),
            "{out}"
        );
    }

    #[test]
    fn one_whitespace_character_is_not_two_spaces() {
        // A non-breaking space is one character but two bytes.
        let out = body("DEALER\nTen.\n\u{a0}\nFour.");
        assert!(
            out.contains("<p class=\"fountain-dialogue\">Ten.</p>"),
            "{out}"
        );
        assert!(
            out.contains("<p class=\"fountain-action\">Four.</p>"),
            "{out}"
        );
    }

    #[test]
    fn a_long_line_of_unmatched_markers_does_not_stall_the_preview() {
        // Every opener used to rescan the rest of the line for its closer.
        let line = "*a ".repeat(40_000);
        let started = std::time::Instant::now();
        let out = body(&line);
        assert!(!out.contains("<em>"));
        assert!(out.contains("*a *a"));
        assert!(
            started.elapsed() < std::time::Duration::from_secs(2),
            "took {:?}",
            started.elapsed()
        );
    }

    #[test]
    fn a_caret_marks_dual_dialogue() {
        let out = body("BRICK\nScrew retirement.\n\nSTEEL ^\nScrew retirement.");
        assert!(
            out.contains(
                "<div class=\"fountain-dual\"><div class=\"fountain-dialogue-block\"><p class=\"fountain-character\">BRICK</p>"
            ),
            "{out}"
        );
        assert!(
            out.contains("<p class=\"fountain-character\">STEEL</p>"),
            "{out}"
        );
        assert_eq!(out.matches("fountain-dialogue-block").count(), 2, "{out}");
    }

    #[test]
    fn transitions_end_in_to_and_stand_alone() {
        let out = body("He leaves.\n\nCUT TO:\n\nEXT. STREET");
        assert!(
            out.contains("<p class=\"fountain-transition\">CUT TO:</p>"),
            "{out}"
        );
    }

    #[test]
    fn a_greater_than_sign_forces_a_transition() {
        let out = body("> Burn to white.");
        assert!(
            out.contains("<p class=\"fountain-transition\">Burn to white.</p>"),
            "{out}"
        );
    }

    #[test]
    fn text_between_angle_brackets_is_centered() {
        let out = body("> THE END <");
        assert!(
            out.contains("<p class=\"fountain-centered\">THE END</p>"),
            "{out}"
        );
    }

    #[test]
    fn a_tilde_marks_lyrics() {
        let out = body("~Willy Wonka! Willy Wonka!\n~The amazing chocolatier!");
        assert!(
            out.contains(
                "<p class=\"fountain-lyric\">Willy Wonka! Willy Wonka!<br>The amazing chocolatier!</p>"
            ),
            "{out}"
        );
    }

    #[test]
    fn action_keeps_line_breaks_and_indentation() {
        let out = body("He opens the card.\n\tA simple little number.\n    Indented too.");
        assert!(
            out.contains(
                "<p class=\"fountain-action\">He opens the card.<br>    A simple little number.<br>    Indented too.</p>"
            ),
            "{out}"
        );
    }

    #[test]
    fn emphasis() {
        let out = body("*italic* **bold** ***both*** _under_");
        assert!(out.contains("<em>italic</em>"), "{out}");
        assert!(out.contains("<strong>bold</strong>"), "{out}");
        assert!(out.contains("<strong><em>both</em></strong>"), "{out}");
        assert!(out.contains("<u>under</u>"), "{out}");
    }

    #[test]
    fn emphasis_markers_can_be_escaped_or_left_open() {
        let out =
            body("He dialed \\*69 and then \\*23.\n\nA lone * star and snake_case_names stay.");
        assert!(out.contains("He dialed *69 and then *23."), "{out}");
        assert!(
            out.contains("A lone * star and snake_case_names stay."),
            "{out}"
        );
        assert!(!out.contains("<em>"), "{out}");
        assert!(!out.contains("<u>"), "{out}");
    }

    #[test]
    fn emphasis_does_not_cross_a_line_break() {
        let out = body("One *two\nthree* four");
        assert!(!out.contains("<em>"), "{out}");
    }

    #[test]
    fn markup_in_the_script_is_shown_as_text() {
        let out = body("<script>alert(1)</script> & <b>bold</b>");
        assert!(!out.contains("<script>"), "{out}");
        assert!(!out.contains("<b>"), "{out}");
        assert!(
            out.contains("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;bold&lt;/b&gt;"),
            "{out}"
        );
    }

    #[test]
    fn notes_and_boneyard_do_not_print() {
        let out = body(
            "Dean smiles. [[too much?]] He waits.\n\n/* cut this\nwhole part */\n\nMara looks away.",
        );
        assert!(
            out.contains("Dean smiles.  He waits.") || out.contains("Dean smiles. He waits."),
            "{out}"
        );
        assert!(!out.contains("too much"), "{out}");
        assert!(!out.contains("cut this"), "{out}");
        assert!(!out.contains("whole part"), "{out}");
        assert!(out.contains("Mara looks away."), "{out}");
    }

    #[test]
    fn a_note_on_its_own_line_does_not_split_a_paragraph() {
        let out = body("First line.\n[[remember the prop]]\nSecond line.");
        assert!(
            out.contains("<p class=\"fountain-action\">First line.<br>Second line.</p>"),
            "{out}"
        );
    }

    #[test]
    fn sections_and_synopses_do_not_print() {
        let out =
            body("# Act One\n\n= Dean makes his offer.\n\nINT. RESTAURANT - NIGHT\n\nCandles.");
        assert!(!out.contains("Act One"), "{out}");
        assert!(!out.contains("makes his offer"), "{out}");
        assert!(out.contains("fountain-scene-heading"), "{out}");
    }

    #[test]
    fn three_equals_signs_break_the_page() {
        let out = body("End of one.\n\n===\n\nStart of two.");
        assert!(
            out.contains("<div class=\"fountain-page-break\"></div>"),
            "{out}"
        );
    }

    #[test]
    fn title_page() {
        let out = body(
            "Title: Night Shift\nCredit: written by\nAuthor: A. Writer\nDraft date: 12/3/2026\nContact:\n    1 Example Road\n    Los Angeles\n\nINT. VAN - NIGHT\n\nStatic.",
        );
        assert!(out.contains("<div class=\"fountain-title-page\">"), "{out}");
        assert!(
            out.contains("<p class=\"fountain-title\">Night Shift</p>"),
            "{out}"
        );
        assert!(
            out.contains("<p class=\"fountain-credit\">written by</p>"),
            "{out}"
        );
        assert!(
            out.contains("<p class=\"fountain-author\">A. Writer</p>"),
            "{out}"
        );
        assert!(
            out.contains("<p class=\"fountain-draft-date\">12/3/2026</p>"),
            "{out}"
        );
        assert!(
            out.contains("<p class=\"fountain-contact\">1 Example Road<br>Los Angeles</p>"),
            "{out}"
        );
        assert!(out.contains("fountain-scene-heading"), "{out}");
        assert!(!out.contains("Title:"), "{out}");
    }

    #[test]
    fn a_title_may_hold_a_colon_and_emphasis() {
        let out = body("Title: _**Night Shift**_: Mara and Dean\n\nMARA\nHello.");
        assert!(
            out.contains(
                "<p class=\"fountain-title\"><u><strong>Night Shift</strong></u>: Mara and Dean</p>"
            ),
            "{out}"
        );
    }

    #[test]
    fn a_first_line_with_an_unknown_key_is_not_a_title_page() {
        let out = body("Mara: I didn't sleep.");
        assert!(!out.contains("fountain-title-page"), "{out}");
        assert!(out.contains("Mara: I didn"), "{out}");
    }

    #[test]
    fn every_block_is_anchored_to_its_source_line() {
        let script =
            "Title: T\n\nINT. VAN - NIGHT\n\nStatic.\nMore static.\n\nDEAN\nGo.\n\nCUT TO:\n";
        assert_eq!(marker_lines(script), vec![0, 2, 4, 7, 10]);
    }

    #[test]
    fn anchors_count_lines_hidden_by_notes_and_boneyard() {
        let script = "/* one\ntwo */\n\n[[note]]\n\nRain.";
        assert_eq!(marker_lines(script), vec![5]);
    }

    #[test]
    fn windows_line_endings_parse_the_same() {
        assert_eq!(
            body("INT. VAN - NIGHT\r\n\r\nDEAN\r\nGo.\r\n"),
            body("INT. VAN - NIGHT\n\nDEAN\nGo.\n")
        );
    }

    #[test]
    fn an_empty_script_renders_an_empty_container() {
        assert_eq!(body(""), "<div class=\"fountain\"></div>");
        assert_eq!(render_fountain("").css, "");
    }
}

use crate::fountain::render_fountain;
use crate::render::{RenderedDocument, render_document};

/// The document formats the app can open, preview and export.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Format {
    #[default]
    Markdown,
    Fountain,
}

impl Format {
    /// The format of a file, chosen by its extension. Anything unrecognised
    /// is Markdown.
    pub fn from_path(path: &str) -> Format {
        let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
        match name.rsplit_once('.') {
            Some((_, ext))
                if FOUNTAIN_EXTENSIONS
                    .iter()
                    .any(|e| ext.eq_ignore_ascii_case(e)) =>
            {
                Format::Fountain
            }
            _ => Format::Markdown,
        }
    }

    /// The format for a name as [`Format::name`] gives it, ignoring case.
    /// Anything unrecognised is Markdown.
    pub fn from_name(name: &str) -> Format {
        if name.eq_ignore_ascii_case(Format::Fountain.name()) {
            Format::Fountain
        } else {
            Format::Markdown
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Format::Markdown => "markdown",
            Format::Fountain => "fountain",
        }
    }

    /// Whether spaces at the end of a line carry meaning and must survive a
    /// save. In Fountain a line of two spaces is a blank line inside a
    /// speech or a note.
    pub fn keeps_trailing_whitespace(self) -> bool {
        self == Format::Fountain
    }

    /// Layout CSS the format's HTML needs wherever it is shown. Selectors
    /// start at the format's own container class.
    pub fn layout_css(self) -> &'static str {
        match self {
            Format::Markdown => "",
            Format::Fountain => include_str!("../../../src/styles/fountain.css"),
        }
    }
}

const FOUNTAIN_EXTENSIONS: [&str; 2] = ["fountain", "spmd"];

pub fn render_as(input: &str, format: Format) -> RenderedDocument {
    match format {
        Format::Markdown => render_document(input),
        Format::Fountain => render_fountain(input),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fountain_files_are_recognised_by_extension() {
        for path in [
            "scene.fountain",
            r"C:\Scripts\Night Shift.FOUNTAIN",
            "/home/writer/draft.spmd",
            "browser:fsa:3:sides.fountain",
        ] {
            assert_eq!(Format::from_path(path), Format::Fountain, "{path}");
        }
    }

    #[test]
    fn every_other_path_is_markdown() {
        for path in [
            "notes.md",
            "README",
            "fountain",
            "scene.fountain.md",
            "scripts.fountain/notes.txt",
            r"C:\drafts.fountain\notes",
            "",
        ] {
            assert_eq!(Format::from_path(path), Format::Markdown, "{path}");
        }
    }

    #[test]
    fn names_round_trip_and_unknown_names_are_markdown() {
        for format in [Format::Markdown, Format::Fountain] {
            assert_eq!(Format::from_name(format.name()), format);
        }
        assert_eq!(Format::from_name("FOUNTAIN"), Format::Fountain);
        assert_eq!(Format::from_name("docx"), Format::Markdown);
        assert_eq!(Format::from_name(""), Format::Markdown);
    }

    #[test]
    fn render_as_uses_the_formats_renderer() {
        let script = "INT. VAN - NIGHT\n\nStatic.";
        assert!(
            render_as(script, Format::Fountain)
                .html
                .contains("fountain-scene-heading")
        );
        assert_eq!(render_as("# Hi", Format::Markdown), render_document("# Hi"));
    }

    #[test]
    fn only_fountain_gives_trailing_spaces_meaning() {
        assert!(Format::Fountain.keeps_trailing_whitespace());
        assert!(!Format::Markdown.keeps_trailing_whitespace());
    }
}

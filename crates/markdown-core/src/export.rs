use crate::format::{Format, render_as};
use crate::themes::theme_css;

pub fn export_html(markdown_text: &str, styled: bool, theme: &str, custom_css: &str) -> String {
    export_html_as(markdown_text, Format::Markdown, styled, theme, custom_css)
}

pub fn export_html_as(
    text: &str,
    format: Format,
    styled: bool,
    theme: &str,
    custom_css: &str,
) -> String {
    let doc = render_as(text, format);
    let body = doc.html;
    // The document's own <style> blocks. An exported file is the document
    // itself, so they apply unscoped, as they would in any HTML page.
    let doc_css = style_tag(&doc.css);
    // After the theme so the format's layout wins over it, before the
    // user's and the document's CSS so those can still adjust it.
    let layout_css = style_tag(format.layout_css());
    if styled {
        let css = theme_css(theme).replace(".remarkable-preview", ".markdown-preview");
        let extra_css = if custom_css.is_empty() {
            String::new()
        } else {
            style_tag(custom_css)
        };
        format!(
            r#"<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>MarkTheCrab Export</title>
<style>{css}</style>
{layout_css}
{extra_css}
{doc_css}
</head>
<body class="markdown-preview">
{body}
</body>
</html>"#
        )
    } else {
        format!(
            r#"<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>MarkTheCrab Export</title>
{layout_css}
{doc_css}
</head>
<body>
{body}
</body>
</html>"#
        )
    }
}

/// `<style>` with `css` inside, unable to close itself early. Empty in,
/// empty out.
fn style_tag(css: &str) -> String {
    if css.trim().is_empty() {
        return String::new();
    }
    format!("<style>{}</style>", css.replace("</", "<\\/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOC: &str = "<style>.red { color: red }</style>\n\n<span class=\"red\">x</span>";

    #[test]
    fn styled_and_plain_exports_keep_the_documents_own_css() {
        for styled in [true, false] {
            let out = export_html(DOC, styled, "github", "");
            assert!(
                out.contains("<style>.red { color: red }</style>"),
                "styled={styled}: {out}"
            );
            assert!(
                out.contains(r#"<span class="red">x</span>"#),
                "styled={styled}: {out}"
            );
        }
    }

    #[test]
    fn fountain_exports_carry_the_screenplay_layout_with_or_without_a_theme() {
        for styled in [true, false] {
            let out = export_html_as("MARA\nHello.", Format::Fountain, styled, "github", "");
            assert!(
                out.contains("<p class=\"fountain-character\">MARA</p>"),
                "styled={styled}: {out}"
            );
            assert!(
                out.contains(".fountain .fountain-dialogue"),
                "styled={styled}: {out}"
            );
        }
    }

    #[test]
    fn the_screenplay_layout_outranks_the_theme_in_a_styled_export() {
        let out = export_html_as("MARA\nHello.", Format::Fountain, true, "github", "");
        let theme = out.find("<style>").expect("theme style");
        let layout = out
            .find(".fountain .fountain-dialogue")
            .expect("layout css");
        assert!(theme < layout, "{out}");
    }

    #[test]
    fn markdown_exports_leave_the_screenplay_layout_out() {
        let out = export_html("# Hi", true, "github", "");
        assert!(!out.contains(".fountain"), "{out}");
    }

    #[test]
    fn document_css_cannot_close_its_style_tag() {
        let out = export_html(
            "<style>a{}</style ><style>b{content:'</style><script>x</script>'}</style>",
            false,
            "github",
            "",
        );
        assert!(!out.contains("<script>"), "{out}");
    }
}

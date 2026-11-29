
import type { Entry } from "../types";

const htmlTags = [
    "a", "abbr", "address", "area", "article", "aside", "audio", "b", "base",
    "bdi", "bdo", "blockquote", "body", "br", "button", "canvas", "caption",
    "cite", "code", "col", "colgroup", "data", "datalist", "dd", "del", "details",
    "dfn", "dialog", "div", "dl", "dt", "em", "embed", "fieldset", "figcaption",
    "figure", "footer", "form", "h[1-6]", "head", "header", "hgroup", "hr", "html",
    "i", "iframe", "img", "input", "ins", "kbd", "label", "legend", "li", "link",
    "main", "map", "mark", "menu", "meta", "meter", "nav", "noscript", "object",
    "ol", "optgroup", "option", "output", "p", "param", "picture", "pre",
    "progress", "q", "rp", "rt", "ruby", "s", "samp", "script", "search", "section",
    "select", "slot", "small", "source", "span", "strong", "style", "sub", "summary",
    "sup", "table", "tbody", "td", "template", "textarea", "tfoot", "th", "thead",
    "time", "title", "tr", "track", "u", "ul", "var", "video", "wbr", "svg", "path",
    "circle", "rect", "g", "line"
].join("|");

const htmlPattern = new RegExp(
    `<!doctype\\s+html\\b|<!--[\\s\\S]*?-->|<\\/?(?:${htmlTags}|[a-z][a-z0-9]*-[a-z0-9-]*)(?=[\\s/>])[^<>]*>`,
    "i"
);

export function interpolateEmailTemplate(
    subject: string | null,
    body: string | null,
    replacements: Entry[] | null
): { subject: string; body: string } {
    const values = Object.assign({}, ...(replacements ?? []));
    const interpolate = (text: string | null): string =>
        (text ?? "").replace(
            /\{\{\s*([^{}]+?)\s*\}\}/g,
            (placeholder, key: string) => {
                const replacement = values[key];
                return replacement === undefined ? placeholder : String(replacement);
            }
        );

    return {
        subject: interpolate(subject),
        body: interpolate(body)
    };
}

export function formatEmailBody(body: string | null): { html: string } {
    const text = body ?? "";

    if (htmlPattern.test(text)) {
        return { html: text };
    }

    const escapedText = text.replace(/[&<>]/g, character => {
        switch (character) {
            case "&":
                return "&amp;";
            case "<":
                return "&lt;";
            default:
                return "&gt;";
        }
    });

    return {
        html: escapedText.replace(/\r\n?|\n/g, "<br>")
    };
}
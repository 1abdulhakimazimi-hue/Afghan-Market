from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import sys

PAGES = [
    "index.html", "apps.html", "app.html", "categories.html", "dashboard.html",
    "settings.html", "downloads.html", "favorites.html", "notifications.html",
    "admin.html", "about.html", "contact.html"
]

class Audit(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.duplicates = []
        self.refs = []
        self.links = 0
        self.controls = 0
        self.placeholder_links = 0
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        ident = attrs.get("id")
        if ident:
            if ident in self.ids:
                self.duplicates.append(ident)
            self.ids.add(ident)
        if tag in ("a", "area"):
            self.links += 1
            href = attrs.get("href")
            if href == "#":
                self.placeholder_links += 1
            if href:
                self.refs.append(("href", href))
        if tag in ("button", "input", "select", "textarea"):
            self.controls += 1
        for key in ("src", "href"):
            value = attrs.get(key)
            if value and key == "src":
                self.refs.append((key, value))

errors = []
total_links = total_controls = total_placeholders = 0
for page in PAGES:
    path = Path(page)
    if not path.is_file():
        errors.append(f"Missing page: {page}")
        continue
    parser = Audit()
    parser.feed(path.read_text(encoding="utf-8"))
    total_links += parser.links
    total_controls += parser.controls
    total_placeholders += parser.placeholder_links
    if parser.duplicates:
        errors.append(f"{page}: duplicate IDs: {', '.join(parser.duplicates)}")
    for kind, value in parser.refs:
        value = value.strip()
        if not value or value.startswith(("#", "data:", "javascript:", "mailto:", "tel:", "blob:")):
            continue
        parts = urlsplit(value)
        if parts.scheme or parts.netloc:
            continue
        target = parts.path
        if not target or target == "/api" or target.startswith("/api/"):
            continue
        if target == "/":
            target = "index.html"
        target = target.lstrip("/")
        if not Path(target).suffix:
            continue
        if not Path(target).is_file():
            errors.append(f"{page}: broken local {kind}: {value}")

print(f"Pages checked: {len(PAGES)}")
print(f"Links checked: {total_links}; interactive controls: {total_controls}; placeholder links: {total_placeholders}")
if errors:
    print("\n".join(errors))
    sys.exit(1)
print("Static page, local asset and duplicate-ID checks passed.")

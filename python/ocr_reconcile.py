import json
import os
import re
import shutil
import sys
import unicodedata
from collections import defaultdict
from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any


MAX_VALID_AMOUNT = 999_999_999_999_999
MIN_OCR_DIM = 900
TARGET_OCR_DIM = 1400
MAX_OCR_DIM = 3000


def _strip_accents(value: str) -> str:
    replaced = value.replace("đ", "d").replace("Đ", "D")
    normalized = unicodedata.normalize("NFKD", replaced)
    return "".join(char for char in normalized if not unicodedata.combining(char))


def _max_pdf_pages() -> int:
    raw = os.getenv("OCR_MAX_PDF_PAGES", "5")
    try:
        parsed = int(raw)
    except (TypeError, ValueError):
        return 5
    return max(1, min(20, parsed))


def preprocess_image_for_ocr(image: Any) -> tuple[Any, dict[str, Any]]:
    """Tiền xử lý ảnh chất lượng thấp/mờ/thiếu tương phản bằng Pillow."""
    from PIL import Image, ImageFilter, ImageOps, ImageStat

    original_width, original_height = image.size
    gray = ImageOps.grayscale(image)
    grayscale_stat = ImageStat.Stat(gray)
    stddev = float(grayscale_stat.stddev[0]) if grayscale_stat.stddev else 0.0

    upscaled = False
    min_side = min(original_width, original_height)
    max_side = max(original_width, original_height)
    if 0 < min_side < MIN_OCR_DIM:
        scale = min(TARGET_OCR_DIM / min_side, MAX_OCR_DIM / max(max_side, 1))
        if scale > 1.05:
            new_size = (max(1, int(round(original_width * scale))), max(1, int(round(original_height * scale))))
            resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.BICUBIC)
            gray = gray.resize(new_size, resample=resample)
            upscaled = True

    # Khử nhiễu nhẹ rồi tăng tương phản và độ sắc nét cho ảnh scan/chụp mờ
    processed = gray.filter(ImageFilter.MedianFilter(size=3))
    processed = ImageOps.autocontrast(processed, cutoff=1)
    processed = processed.filter(ImageFilter.SHARPEN)

    low_resolution = min_side < 400
    low_contrast = stddev < 22.0
    quality = {
        "original_size": [original_width, original_height],
        "processed_size": list(processed.size),
        "upscaled": upscaled,
        "low_resolution": low_resolution,
        "low_contrast": low_contrast,
        "contrast_stddev": round(stddev, 2),
    }
    return processed, quality


def read_pages(file_path: str) -> list[Any]:
    from PIL import Image, ImageOps

    path = Path(file_path)
    if path.suffix.lower() == ".pdf":
        try:
            import fitz
        except ImportError as error:
            raise RuntimeError("Thiếu thư viện PyMuPDF (fitz) để đọc hóa đơn PDF.") from error
        pages: list[Any] = []
        max_pages = _max_pdf_pages()
        with fitz.open(path) as document:
            if document.is_encrypted:
                raise ValueError("PDF được bảo vệ bằng mật khẩu.")
            for page in document[:max_pages]:
                pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
                pages.append(Image.frombytes("RGB", [pixmap.width, pixmap.height], pixmap.samples))
        if not pages:
            raise ValueError("PDF không có trang để đọc.")
        return pages

    with Image.open(path) as image:
        return [ImageOps.grayscale(image.copy())]


def _extract_pdf_pages_with_text_or_images(file_path: str) -> tuple[list[dict[str, Any]], int]:
    """Đọc PDF nhiều trang: ưu tiên lớp text nhúng nếu rõ ràng, fallback sang ảnh OCR."""
    from PIL import Image

    try:
        import fitz
    except ImportError as error:
        raise RuntimeError("Thiếu thư viện PyMuPDF (fitz) để đọc hóa đơn PDF.") from error

    max_pages = _max_pdf_pages()
    extracted: list[dict[str, Any]] = []
    with fitz.open(file_path) as document:
        if document.is_encrypted:
            raise ValueError("PDF được bảo vệ bằng mật khẩu.")
        total_pages = len(document)
        if total_pages == 0:
            raise ValueError("PDF không có trang để đọc.")
        for page in document[:max_pages]:
            embedded_text = ""
            if hasattr(page, "get_text"):
                try:
                    embedded_text = str(page.get_text("text") or "").strip()
                except Exception:
                    embedded_text = ""
            text_lines = [line.strip() for line in embedded_text.splitlines() if line.strip()]
            alnum_chars = sum(len(re.findall(r"[0-9A-Za-zÀ-ỹ]", line)) for line in text_lines)
            if len(text_lines) >= 2 and alnum_chars >= 15:
                extracted.append({"mode": "text", "lines": text_lines})
            else:
                pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
                image = Image.frombytes("RGB", [pixmap.width, pixmap.height], pixmap.samples)
                extracted.append({"mode": "image", "image": image})
    return extracted, total_pages


SHORTHAND_MULTIPLIERS = {
    "k": Decimal("1000"),
    "nghin": Decimal("1000"),
    "ngan": Decimal("1000"),
    "tr": Decimal("1000000"),
    "trieu": Decimal("1000000"),
    "m": Decimal("1000000"),
}


def parse_amount(value: str) -> int:
    raw = str(value).strip()
    if not raw:
        return 0

    # Hỗ trợ dạng viết tắt tiền Việt: 150k, 1.5tr, 1,5 triệu, 250 nghìn
    ascii_raw = _strip_accents(raw).lower()
    shorthand_match = re.fullmatch(
        r"(?:vnd|d|₫)?\s*(\d+(?:[.,]\d{1,3})?)\s*(k|nghin|ngan|tr|trieu|m)\s*(?:vnd|d|₫)?",
        ascii_raw,
    )
    if shorthand_match:
        num_str = shorthand_match.group(1).replace(",", ".")
        unit = shorthand_match.group(2)
        try:
            amount = (Decimal(num_str) * SHORTHAND_MULTIPLIERS[unit]).quantize(
                Decimal("1"), rounding=ROUND_HALF_UP
            )
        except InvalidOperation:
            return 0
        result = int(amount)
        return result if 0 < result <= MAX_VALID_AMOUNT else 0

    # Bỏ ký hiệu tiền tệ & hậu tố hóa đơn kiểu ",-" hoặc "/-"
    cleaned = re.sub(r"(?i)vn[dđ]", "", raw)
    cleaned = cleaned.replace("₫", "").replace("đ", "").replace("Đ", "")
    cleaned = re.sub(r"[.,]/-$|,-$|/-$", "", cleaned.strip())
    cleaned = re.sub(r"[^0-9.,\s]", "", cleaned).strip("., \t")
    if not cleaned or re.search(r"[.,]{2,}", cleaned):
        return 0

    # Nếu có khoảng trắng giữa các cụm chữ số: chỉ gộp khi đúng dạng nhóm hàng nghìn (vd: "1 250 000")
    if re.search(r"\s", cleaned):
        space_parts = cleaned.split()
        if len(space_parts) >= 2 and all(re.fullmatch(r"\d+", p) for p in space_parts):
            if 1 <= len(space_parts[0]) <= 3 and all(len(p) == 3 for p in space_parts[1:]):
                cleaned = "".join(space_parts)
            else:
                return 0
        else:
            cleaned = re.sub(r"\s+", "", cleaned)
            if not cleaned or re.search(r"[.,]{2,}", cleaned):
                return 0

    has_dot = "." in cleaned
    has_comma = "," in cleaned
    if has_dot and has_comma:
        last_sep = max(cleaned.rfind("."), cleaned.rfind(","))
        int_part = cleaned[:last_sep]
        frac_part = cleaned[last_sep + 1:]
        other_sep = "," if cleaned[last_sep] == "." else "."
        if cleaned[last_sep] in int_part:
            return 0
        groups = int_part.split(other_sep)
        if not (1 <= len(groups[0]) <= 3 and all(len(g) == 3 for g in groups[1:])):
            return 0
        cleaned = "".join(groups) + "." + frac_part
    elif has_dot or has_comma:
        sep = "." if has_dot else ","
        parts = cleaned.split(sep)
        if len(parts) > 2:
            if 1 <= len(parts[0]) <= 3 and all(len(g) == 3 for g in parts[1:]):
                cleaned = "".join(parts)
            else:
                return 0
        else:
            left, right = parts
            if len(right) == 3 and 1 <= len(left) <= 3:
                cleaned = left + right
            else:
                cleaned = left + "." + right

    try:
        amount = Decimal(cleaned).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    except InvalidOperation:
        return 0
    result = int(amount)
    return result if 0 < result <= MAX_VALID_AMOUNT else 0


VENDOR_SKIP_RE = re.compile(
    r"^(cong hoa|doc lap|hoa don|phieu thanh toan|phieu tinh tien|bien lai|invoice|receipt|"
    r"vat|mst|ma so thue|tax|so hd|ky hieu|mau so|ngay\s+\d|trang\s+\d|page\s+\d|cam on|"
    r"hotline|tong dai|sdt|dien thoai|dia chi)"
)
STRONG_TOTAL_KEYWORDS_RE = re.compile(
    r"(tong cong|tong tien thanh toan|tong thanh toan|tong tien|khach phai tra|"
    r"so tien thanh toan|phai tra|grand total|amount due|total due|total amount)"
)
FALLBACK_TOTAL_KEYWORDS_RE = re.compile(
    r"(thanh toan|thanh tien|total\b|tong\b|cong\b)"
)
NON_TOTAL_LINE_RE = re.compile(
    r"(tong dai|tong so luong|tong diem|tien khach dua|khach dua|tien thua|tien thoi|"
    r"tien mat nhan|chiet khau|giam gia|diem tich luy|ma khuyen mai|hotline)"
)


def _valid_calendar_date(year: int, month: int, day: int) -> str | None:
    if not (2000 <= year <= 2100):
        return None
    try:
        return datetime(year, month, day).date().isoformat()
    except ValueError:
        return None


def parse_invoice_date(lines: list[str], default_date: str | None = None) -> str:
    for line in lines:
        ascii_line = _strip_accents(line).lower()
        # 1) "Ngày 24 tháng 12 năm 2026"
        vn_match = re.search(r"ngay\s+(\d{1,2})\s+thang\s+(\d{1,2})\s+nam\s+(\d{4})", ascii_line)
        if vn_match:
            parsed = _valid_calendar_date(int(vn_match.group(3)), int(vn_match.group(2)), int(vn_match.group(1)))
            if parsed:
                return parsed
        # 2) "05 Thg 12 2026" hoặc "05 Th12, 2026"
        thg_match = re.search(r"\b(\d{1,2})\s+th(?:g|ang)?\.?\s*(\d{1,2})[,\s]+(\d{4})\b", ascii_line)
        if thg_match:
            parsed = _valid_calendar_date(int(thg_match.group(3)), int(thg_match.group(2)), int(thg_match.group(1)))
            if parsed:
                return parsed
        # 3) YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
        iso_match = re.search(r"\b(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})\b", line)
        if iso_match:
            parsed = _valid_calendar_date(int(iso_match.group(1)), int(iso_match.group(2)), int(iso_match.group(3)))
            if parsed:
                return parsed
        # 4) DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
        dmy_match = re.search(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b", line)
        if dmy_match:
            parsed = _valid_calendar_date(int(dmy_match.group(3)), int(dmy_match.group(2)), int(dmy_match.group(1)))
            if parsed:
                return parsed
        # 5) DD/MM/YY, DD-MM-YY, DD.MM.YY
        short_match = re.search(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})\b", line)
        if short_match:
            parsed = _valid_calendar_date(
                2000 + int(short_match.group(3)),
                int(short_match.group(2)),
                int(short_match.group(1)),
            )
            if parsed:
                return parsed

    return default_date or datetime.today().date().isoformat()


def _extract_amounts_from_line(line: str) -> list[int]:
    # Loại bỏ phần trăm thuế (vd: VAT 10%, 8%), ngày tháng và mã hóa đơn đứng sau "Mã/Code/Số/HD:"
    sanitized = re.sub(r"\b\d+(?:[.,]\d+)?\s*%", "", line)
    sanitized = re.sub(r"\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b", "", sanitized)
    sanitized = re.sub(r"\b\d{4}[/.-]\d{1,2}[/.-]\d{1,2}\b", "", sanitized)
    sanitized = re.sub(r"(?i)\b(?:m[aã]|code|s[oố]|hd|ref|mst)\s*[:#-]?\s*[a-z0-9-]{4,}", "", sanitized)

    valid_amounts: list[int] = []
    # Ưu tiên bắt cả dạng shorthand (150k, 1.5tr, 2 triệu)
    shorthand_tokens = re.findall(
        r"(?i)(?<!\w)\d+(?:[.,]\d{1,3})?\s*(?:k|ngh[iì]n|ng[aà]n|tr|tri[eệ]u)(?!\w)",
        sanitized,
    )
    for token in shorthand_tokens:
        parsed = parse_amount(token)
        if parsed >= 100:
            valid_amounts.append(parsed)

    # Bắt số tiền chuẩn (có dấu chấm, phẩy, hoặc khoảng trắng phân cách nghìn, hậu tố ,- / đ / VND)
    candidates = re.findall(r"(?<!\w)\d[\d., ]*(?:,-|/-)?(?!\w)", sanitized)
    for token in candidates:
        compact = re.sub(r"\s+", "", token).rstrip(",-/")
        # Bỏ qua chuỗi >= 10 chữ số liền nhau không có dấu phân cách (thường là SĐT/mã hóa đơn)
        if compact.isdigit() and len(compact) >= 10:
            continue
        parsed = parse_amount(token)
        if parsed >= 100:
            valid_amounts.append(parsed)
    return valid_amounts


def parse_invoice_lines(lines: list[str], default_date: str | None = None) -> dict[str, Any]:
    cleaned_lines = [str(line).strip() for line in lines if str(line).strip()]

    vendor = "Không xác định"
    for line in cleaned_lines:
        ascii_lower = _strip_accents(line).lower()
        if VENDOR_SKIP_RE.search(ascii_lower):
            continue
        if len(re.findall(r"[a-zA-Z]", ascii_lower)) < 3:
            continue
        vendor = line[:100]
        break

    invoice_date = parse_invoice_date(cleaned_lines, default_date=default_date)

    def find_total(keyword_regex: re.Pattern[str]) -> int:
        for idx in range(len(cleaned_lines) - 1, -1, -1):
            line = cleaned_lines[idx]
            ascii_lower = _strip_accents(line).lower()
            if NON_TOTAL_LINE_RE.search(ascii_lower):
                continue
            if not keyword_regex.search(ascii_lower):
                continue
            amounts = _extract_amounts_from_line(line)
            if not amounts and idx + 1 < len(cleaned_lines):
                # Hỗ trợ bố cục 2 dòng: nhãn "Tổng cộng" ở dòng trên, số tiền ở dòng ngay dưới
                next_line = cleaned_lines[idx + 1]
                next_ascii = _strip_accents(next_line).lower()
                if not NON_TOTAL_LINE_RE.search(next_ascii):
                    amounts = _extract_amounts_from_line(next_line)
            if amounts:
                return max(amounts)
        return 0

    total_amount = find_total(STRONG_TOTAL_KEYWORDS_RE)
    if total_amount == 0:
        total_amount = find_total(FALLBACK_TOTAL_KEYWORDS_RE)

    return {
        "vendor_name": vendor,
        "invoice_date": invoice_date,
        "total_amount": total_amount,
    }


def _ocr_single_image(page: Any, pytesseract_mod: Any, lang: str) -> tuple[list[str], list[float], dict[str, Any]]:
    processed, quality = preprocess_image_for_ocr(page)
    data = pytesseract_mod.image_to_data(
        processed,
        lang=lang,
        output_type=pytesseract_mod.Output.DICT,
    )
    grouped_words: defaultdict[tuple[int, int, int], list[str]] = defaultdict(list)
    line_order: list[tuple[int, int, int]] = []
    confidences: list[float] = []
    total_items = len(data.get("text", []))
    for idx in range(total_items):
        word = str(data["text"][idx] or "").strip()
        if not word:
            continue
        key = (
            int(data.get("block_num", [0] * total_items)[idx] or 0),
            int(data.get("par_num", [0] * total_items)[idx] or 0),
            int(data.get("line_num", [0] * total_items)[idx] or 0),
        )
        if key not in grouped_words:
            line_order.append(key)
        grouped_words[key].append(word)
        try:
            conf_val = float(data["conf"][idx])
        except (TypeError, ValueError):
            continue
        if conf_val >= 0:
            confidences.append(conf_val)

    page_lines: list[str] = []
    for key in line_order:
        assembled = " ".join(grouped_words[key]).strip()
        if assembled:
            page_lines.append(assembled)
    return page_lines, confidences, quality


def extract_invoice_info(file_path: str) -> dict[str, Any]:
    path = Path(file_path)
    lines: list[str] = []
    confidences: list[float] = []
    quality_flags: list[dict[str, Any]] = []
    pages_processed = 0
    total_pages = 1
    lang = os.getenv("TESSERACT_LANG", "vie+eng")

    pytesseract_mod: Any = None

    def get_pytesseract() -> Any:
        nonlocal pytesseract_mod
        if pytesseract_mod is None:
            import pytesseract as pt

            command = os.getenv("TESSERACT_CMD") or shutil.which("tesseract")
            if command:
                pt.pytesseract.tesseract_cmd = command
            pytesseract_mod = pt
        return pytesseract_mod

    if path.suffix.lower() == ".pdf":
        page_entries, total_pages = _extract_pdf_pages_with_text_or_images(file_path)
        pages_processed = len(page_entries)
        for entry in page_entries:
            if entry["mode"] == "text":
                lines.extend(entry["lines"])
                confidences.append(99.0)
            else:
                pt = get_pytesseract()
                page_lines, page_confs, quality = _ocr_single_image(entry["image"], pt, lang)
                lines.extend(page_lines)
                confidences.extend(page_confs)
                quality_flags.append(quality)
    else:
        pages = read_pages(file_path)
        pages_processed = len(pages)
        total_pages = len(pages)
        pt = get_pytesseract()
        for page in pages:
            page_lines, page_confs, quality = _ocr_single_image(page, pt, lang)
            lines.extend(page_lines)
            confidences.extend(page_confs)
            quality_flags.append(quality)

    parsed = parse_invoice_lines(lines)
    ocr_confidence = round(sum(confidences) / len(confidences) / 100, 4) if confidences else 0.0
    parsed["ocr_confidence"] = ocr_confidence
    parsed["pages_processed"] = pages_processed
    parsed["total_pages"] = total_pages
    parsed["low_quality_warning"] = bool(
        ocr_confidence < 0.60
        or any(q.get("low_resolution") or q.get("low_contrast") for q in quality_flags)
    )
    return parsed


def main() -> int:
    if len(sys.argv) != 2:
        print("Cách dùng: ocr_reconcile.py <ảnh-hoặc-pdf>", file=sys.stderr)
        return 2
    try:
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")
        if hasattr(sys.stderr, "reconfigure"):
            sys.stderr.reconfigure(encoding="utf-8")
        result = extract_invoice_info(sys.argv[1])
    except (OSError, RuntimeError, ValueError) as error:
        print(f"OCR thất bại: {error}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

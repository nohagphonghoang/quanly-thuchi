import json
import os
import re
import shutil
import sys
from collections import defaultdict
from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any

import pytesseract
from PIL import Image, ImageOps


def read_pages(file_path: str) -> list[Image.Image]:
    path = Path(file_path)
    if path.suffix.lower() == ".pdf":
        try:
            import fitz
        except ImportError as error:
            raise RuntimeError("Thiếu thư viện PyMuPDF (fitz) để đọc hóa đơn PDF.") from error
        pages: list[Image.Image] = []
        with fitz.open(path) as document:
            if document.is_encrypted:
                raise ValueError("PDF được bảo vệ bằng mật khẩu.")
            for page in document[:5]:
                pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
                pages.append(Image.frombytes("RGB", [pixmap.width, pixmap.height], pixmap.samples))
        if not pages:
            raise ValueError("PDF không có trang để đọc.")
        return pages

    with Image.open(path) as image:
        return [ImageOps.grayscale(image.copy())]


def parse_amount(value: str) -> int:
    cleaned = re.sub(r"(?i)vnd", "", str(value).strip())
    cleaned = cleaned.replace("₫", "").replace("đ", "").replace("Đ", "")
    cleaned = re.sub(r"\s+", "", cleaned)
    cleaned = re.sub(r"[^0-9.,]", "", cleaned).strip(".,")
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
    return result if 0 < result <= 999_999_999_999_999 else 0


def extract_invoice_info(file_path: str) -> dict[str, Any]:
    command = os.getenv("TESSERACT_CMD") or shutil.which("tesseract")
    if command:
        pytesseract.pytesseract.tesseract_cmd = command

    pages = read_pages(file_path)
    lines: list[str] = []
    confidences: list[float] = []
    lang = os.getenv("TESSERACT_LANG", "vie+eng")

    for page in pages:
        processed = ImageOps.autocontrast(page.convert("L"))
        # Chỉ gọi Tesseract 1 lần mỗi trang bằng image_to_data và dựng lại dòng văn bản
        data = pytesseract.image_to_data(
            processed,
            lang=lang,
            output_type=pytesseract.Output.DICT,
        )
        grouped_words: defaultdict[tuple[int, int, int], list[str]] = defaultdict(list)
        line_order: list[tuple[int, int, int]] = []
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

        for key in line_order:
            assembled = " ".join(grouped_words[key]).strip()
            if assembled:
                lines.append(assembled)
    vendor = next(
        (line[:100] for line in lines if not re.search(r"(?i)^(hóa đơn|invoice|vat|mã số thuế)", line)),
        "Không xác định",
    )
    invoice_date = datetime.today().date().isoformat()
    for line in lines:
        match = re.search(r"\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b", line)
        if match:
            try:
                invoice_date = datetime(
                    int(match.group(3)), int(match.group(2)), int(match.group(1))
                ).date().isoformat()
                break
            except ValueError:
                continue
        match = re.search(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b", line)
        if match:
            try:
                invoice_date = datetime(
                    int(match.group(1)), int(match.group(2)), int(match.group(3))
                ).date().isoformat()
                break
            except ValueError:
                continue

    total_amount = 0
    for line in reversed(lines):
        if re.search(r"(?i)(tổng|thanh toán|total|cộng)", line):
            candidates = re.findall(r"(?<!\w)\d[\d., ]{2,}", line)
            if candidates:
                total_amount = parse_amount(candidates[-1])
                if total_amount:
                    break

    return {
        "vendor_name": vendor,
        "invoice_date": invoice_date,
        "total_amount": total_amount,
        "ocr_confidence": round(sum(confidences) / len(confidences) / 100, 4)
        if confidences else 0.0,
    }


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

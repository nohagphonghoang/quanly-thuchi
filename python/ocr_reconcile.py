import json
import os
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

import fitz
import pytesseract
from PIL import Image, ImageOps


def read_pages(file_path: str) -> list[Image.Image]:
    path = Path(file_path)
    if path.suffix.lower() == ".pdf":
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
    digits = re.sub(r"\D", "", value)
    return int(digits) if digits else 0


def extract_invoice_info(file_path: str) -> dict[str, Any]:
    command = os.getenv("TESSERACT_CMD") or shutil.which("tesseract")
    if command:
        pytesseract.pytesseract.tesseract_cmd = command

    pages = read_pages(file_path)
    texts: list[str] = []
    confidences: list[float] = []
    for page in pages:
        processed = ImageOps.autocontrast(page.convert("L"))
        texts.append(pytesseract.image_to_string(processed, lang=os.getenv("TESSERACT_LANG", "vie+eng")))
        data = pytesseract.image_to_data(
            processed,
            lang=os.getenv("TESSERACT_LANG", "vie+eng"),
            output_type=pytesseract.Output.DICT,
        )
        for confidence, text in zip(data["conf"], data["text"]):
            if text.strip():
                try:
                    value = float(confidence)
                except (TypeError, ValueError):
                    continue
                if value >= 0:
                    confidences.append(value)

    lines = [line.strip() for text in texts for line in text.splitlines() if line.strip()]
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

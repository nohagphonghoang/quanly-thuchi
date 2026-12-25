import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image, ImageDraw, ImageFilter

from ocr_reconcile import (
    extract_invoice_info,
    parse_amount,
    parse_invoice_date,
    parse_invoice_lines,
    preprocess_image_for_ocr,
    read_pages,
)


RECEIPT_FIXTURES = [
    {
        "name": "highlands_vat_and_code",
        "lines": [
            "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM",
            "PHIẾU THANH TOÁN",
            "MST: 0312345678",
            "Highlands Coffee - Nguyễn Huệ",
            "Ngày 24.12.2026 14:30",
            "Trà sen vàng 45.000",
            "TONG CONG (VAT 10%): 150.000 đ Mã HD: 2026122401",
            "Tổng đài hỗ trợ: 1900 1755",
        ],
        "expected": {
            "vendor_name": "Highlands Coffee - Nguyễn Huệ",
            "invoice_date": "2026-12-24",
            "total_amount": 150000,
        },
    },
    {
        "name": "supermarket_prose_date_and_change",
        "lines": [
            "Siêu thị Co.opmart Lý Thường Kiệt",
            "Ngày 05 tháng 11 năm 2026",
            "Sữa tươi 1L - Thành tiền: 38.000",
            "Gạo ST25 - Thành tiền: 282.000",
            "Khách phải trả: 320,000 VND",
            "Tiền khách đưa: 500,000 VND",
            "Tiền thối: 180,000 VND",
        ],
        "expected": {
            "vendor_name": "Siêu thị Co.opmart Lý Thường Kiệt",
            "invoice_date": "2026-11-05",
            "total_amount": 320000,
        },
    },
    {
        "name": "convenience_short_year_and_two_line_total",
        "lines": [
            "Cửa hàng tiện lợi GS25",
            "09/08/26 19:20",
            "Nước suối 10.000",
            "Cơm nắm 65.000",
            "TỔNG THANH TOÁN",
            "75.000,-",
        ],
        "expected": {
            "vendor_name": "Cửa hàng tiện lợi GS25",
            "invoice_date": "2026-08-09",
            "total_amount": 75000,
        },
    },
    {
        "name": "e_invoice_thg_date_space_thousands",
        "lines": [
            "HÓA ĐƠN GIÁ TRỊ GIA TĂNG",
            "Ký hiệu: 1C26TAA",
            "Công ty Điện lực TP.HCM",
            "05 Thg 12 2026",
            "Số tiền thanh toán: 1 250 000 VNĐ",
        ],
        "expected": {
            "vendor_name": "Công ty Điện lực TP.HCM",
            "invoice_date": "2026-12-05",
            "total_amount": 1250000,
        },
    },
    {
        "name": "shorthand_receipt_vietnamese",
        "lines": [
            "Quán Bún Bò Huế Cô Lan",
            "2026.07.15",
            "Bún bò đặc biệt",
            "Tổng tiền: 120k",
        ],
        "expected": {
            "vendor_name": "Quán Bún Bò Huế Cô Lan",
            "invoice_date": "2026-07-15",
            "total_amount": 120000,
        },
    },
]


class _FakePixmap:
    def __init__(self, width: int = 240, height: int = 160):
        self.width = width
        self.height = height
        self.samples = bytes([240] * (width * height * 3))


class _FakePdfPage:
    def __init__(self, text: str = "", pixmap: _FakePixmap | None = None):
        self._text = text
        self._pixmap = pixmap or _FakePixmap()

    def get_text(self, mode: str = "text") -> str:
        return self._text

    def get_pixmap(self, matrix=None, alpha=False):
        return self._pixmap


class _FakePdfDocument:
    def __init__(self, pages: list[_FakePdfPage], is_encrypted: bool = False):
        self._pages = pages
        self.is_encrypted = is_encrypted

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def __len__(self):
        return len(self._pages)

    def __getitem__(self, item):
        return self._pages[item]


class OcrReconcileTests(unittest.TestCase):
    def test_parse_amount_handles_vietnamese_and_international_formats(self):
        cases = [
            ("150.000 đ", 150000),
            ("50000.000", 50000),
            ("50000.0000", 50000),
            ("1,250,000.50", 1250001),
            ("1 250 000 VNĐ", 1250000),
            ("150.000,-", 150000),
            ("245,000/-", 245000),
            ("VND 89.500", 89500),
            ("150k", 150000),
            ("150,5k", 150500),
            ("1.5tr", 1500000),
            ("2,25 triệu", 2250000),
            ("350 nghìn", 350000),
            ("100..50", 0),
            ("15 20", 0),
            ("", 0),
        ]
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(parse_amount(raw), expected)

    def test_parse_invoice_date_formats(self):
        cases = [
            (["Ngày 5 tháng 1 năm 2026"], "2026-01-05"),
            (["05 Thg 12 2026"], "2026-12-05"),
            (["Ngày 14 Th11, 2026"], "2026-11-14"),
            (["2026-03-09"], "2026-03-09"),
            (["2026/04/18"], "2026-04-18"),
            (["2026.06.21"], "2026-06-21"),
            (["24-12-2026"], "2026-12-24"),
            (["09/08/26"], "2026-08-09"),
            (["Không có ngày"], "2026-01-01"),
        ]
        for lines, expected in cases:
            with self.subTest(lines=lines):
                self.assertEqual(parse_invoice_date(lines, default_date="2026-01-01"), expected)

    def test_fixture_suite_extracts_vendor_date_and_total(self):
        for fixture in RECEIPT_FIXTURES:
            with self.subTest(fixture=fixture["name"]):
                result = parse_invoice_lines(fixture["lines"])
                self.assertEqual(result["vendor_name"], fixture["expected"]["vendor_name"])
                self.assertEqual(result["invoice_date"], fixture["expected"]["invoice_date"])
                self.assertEqual(result["total_amount"], fixture["expected"]["total_amount"])

    def test_low_quality_image_preprocessing_upscales_and_flags_quality(self):
        # Ảnh độ phân giải thấp, tương phản kém và bị làm mờ Gaussian
        low_res = Image.new("RGB", (260, 140), color=(135, 135, 135))
        draw = ImageDraw.Draw(low_res)
        draw.rectangle([15, 20, 245, 120], outline=(150, 150, 150), width=2)
        draw.text((25, 45), "TOTAL 150.000", fill=(160, 160, 160))
        blurry = low_res.filter(ImageFilter.GaussianBlur(radius=1.2))

        processed, quality = preprocess_image_for_ocr(blurry)
        self.assertEqual(processed.mode, "L")
        self.assertTrue(quality["upscaled"])
        self.assertTrue(quality["low_resolution"])
        self.assertTrue(quality["low_contrast"])
        self.assertGreaterEqual(min(processed.size), 900)

        with tempfile.TemporaryDirectory() as tmpdir:
            img_path = Path(tmpdir) / "blurry_receipt.png"
            blurry.save(img_path, format="PNG")
            pages = read_pages(str(img_path))
            self.assertEqual(len(pages), 1)
            self.assertEqual(pages[0].mode, "L")

    def test_extract_invoice_info_handles_low_quality_image_with_mock_tesseract(self):
        fake_pt = types.SimpleNamespace(
            pytesseract=types.SimpleNamespace(tesseract_cmd="tesseract"),
            Output=types.SimpleNamespace(DICT="dict"),
            image_to_data=lambda img, lang, output_type: {
                "text": ["Highlands", "Coffee", "24/12/2026", "Tong", "cong:", "185.000", "d"],
                "block_num": [1, 1, 1, 2, 2, 2, 2],
                "par_num": [1, 1, 1, 1, 1, 1, 1],
                "line_num": [1, 1, 2, 1, 1, 1, 1],
                "conf": ["48", "52", "55", "45", "50", "51", "49"],
            },
        )
        with tempfile.TemporaryDirectory() as tmpdir:
            img_path = Path(tmpdir) / "low_quality.jpg"
            Image.new("RGB", (300, 180), color=(140, 140, 140)).save(img_path, format="JPEG", quality=25)
            with mock.patch.dict(sys.modules, {"pytesseract": fake_pt}):
                result = extract_invoice_info(str(img_path))

        self.assertEqual(result["vendor_name"], "Highlands Coffee")
        self.assertEqual(result["invoice_date"], "2026-12-24")
        self.assertEqual(result["total_amount"], 185000)
        self.assertLess(result["ocr_confidence"], 0.60)
        self.assertTrue(result["low_quality_warning"])
        self.assertEqual(result["pages_processed"], 1)

    def test_multipage_pdf_uses_embedded_text_and_totals_from_last_page(self):
        page1 = _FakePdfPage(
            text="HÓA ĐƠN GIÁ TRỊ GIA TĂNG\nSiêu thị Điện Máy Xanh\nNgày 18/11/2026\nTrang 1/3\nMặt hàng 1 - Thành tiền: 450.000 đ\n"
        )
        page2 = _FakePdfPage(
            text="Trang 2/3\nMặt hàng 2 - Thành tiền: 550.000 đ\nMặt hàng 3 - Thành tiền: 250.000 đ\n"
        )
        page3 = _FakePdfPage(
            text="Trang 3/3\nCộng tiền hàng: 1.250.000 đ\nThuế GTGT 10%: 125.000 đ\nTổng cộng tiền thanh toán: 1.375.000 VNĐ\n"
        )
        fake_fitz = types.SimpleNamespace(
            Matrix=lambda x, y: (x, y),
            open=lambda path: _FakePdfDocument([page1, page2, page3]),
        )
        with mock.patch.dict(sys.modules, {"fitz": fake_fitz}):
            result = extract_invoice_info("invoice_multipage.pdf")

        self.assertEqual(result["vendor_name"], "Siêu thị Điện Máy Xanh")
        self.assertEqual(result["invoice_date"], "2026-11-18")
        self.assertEqual(result["total_amount"], 1375000)
        self.assertEqual(result["pages_processed"], 3)
        self.assertEqual(result["total_pages"], 3)
        self.assertGreaterEqual(result["ocr_confidence"], 0.95)
        self.assertFalse(result["low_quality_warning"])

    def test_multipage_scanned_pdf_caps_pages_and_falls_back_to_ocr(self):
        scanned_pages = [_FakePdfPage(text="") for _ in range(7)]
        call_index = {"n": 0}

        def fake_image_to_data(img, lang, output_type):
            call_index["n"] += 1
            if call_index["n"] == 1:
                return {
                    "text": ["WinMart+", "12/10/2026"],
                    "block_num": [1, 1],
                    "par_num": [1, 1],
                    "line_num": [1, 2],
                    "conf": ["88", "86"],
                }
            if call_index["n"] == 5:
                return {
                    "text": ["Tong", "cong:", "890.000", "VND"],
                    "block_num": [1, 1, 1, 1],
                    "par_num": [1, 1, 1, 1],
                    "line_num": [1, 1, 1, 1],
                    "conf": ["84", "85", "90", "88"],
                }
            return {
                "text": ["Item", "50.000"],
                "block_num": [1, 1],
                "par_num": [1, 1],
                "line_num": [1, 1],
                "conf": ["82", "80"],
            }

        fake_fitz = types.SimpleNamespace(
            Matrix=lambda x, y: (x, y),
            open=lambda path: _FakePdfDocument(scanned_pages),
        )
        fake_pt = types.SimpleNamespace(
            pytesseract=types.SimpleNamespace(tesseract_cmd="tesseract"),
            Output=types.SimpleNamespace(DICT="dict"),
            image_to_data=fake_image_to_data,
        )
        with mock.patch.dict(os.environ, {"OCR_MAX_PDF_PAGES": "5"}):
            with mock.patch.dict(sys.modules, {"fitz": fake_fitz, "pytesseract": fake_pt}):
                result = extract_invoice_info("scanned_7pages.pdf")

        self.assertEqual(result["pages_processed"], 5)
        self.assertEqual(result["total_pages"], 7)
        self.assertEqual(result["vendor_name"], "WinMart+")
        self.assertEqual(result["invoice_date"], "2026-10-12")
        self.assertEqual(result["total_amount"], 890000)

    def test_encrypted_and_empty_pdf_raise_clear_errors(self):
        encrypted_fitz = types.SimpleNamespace(
            Matrix=lambda x, y: (x, y),
            open=lambda path: _FakePdfDocument([], is_encrypted=True),
        )
        with mock.patch.dict(sys.modules, {"fitz": encrypted_fitz}):
            with self.assertRaises(ValueError):
                extract_invoice_info("locked.pdf")

        empty_fitz = types.SimpleNamespace(
            Matrix=lambda x, y: (x, y),
            open=lambda path: _FakePdfDocument([], is_encrypted=False),
        )
        with mock.patch.dict(sys.modules, {"fitz": empty_fitz}):
            with self.assertRaises(ValueError):
                extract_invoice_info("empty.pdf")


if __name__ == "__main__":
    unittest.main()

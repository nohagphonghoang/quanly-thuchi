import unittest

from ocr_reconcile import parse_amount, parse_invoice_lines


class OcrReconcileTests(unittest.TestCase):
    def test_parse_amount_handles_vnd_and_decimal_zeros(self):
        self.assertEqual(parse_amount("150.000 đ"), 150000)
        self.assertEqual(parse_amount("50000.000"), 50000)
        self.assertEqual(parse_amount("50000.0000"), 50000)
        self.assertEqual(parse_amount("1,250,000.50"), 1250001)
        self.assertEqual(parse_amount("100..50"), 0)

    def test_extracts_vendor_date_and_total_from_vietnamese_receipt(self):
        lines = [
            "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM",
            "PHIẾU THANH TOÁN",
            "MST: 0312345678",
            "Highlands Coffee - Nguyễn Huệ",
            "Ngày 24.12.2026 14:30",
            "Trà sen vàng 45.000",
            "TONG CONG (VAT 10%): 150.000 đ Mã HD: 2026122401",
        ]
        result = parse_invoice_lines(lines)
        self.assertEqual(result["vendor_name"], "Highlands Coffee - Nguyễn Huệ")
        self.assertEqual(result["invoice_date"], "2026-12-24")
        self.assertEqual(result["total_amount"], 150000)

    def test_extracts_vietnamese_prose_date_and_short_year(self):
        prose = parse_invoice_lines([
            "Siêu thị Co.opmart",
            "Ngày 05 tháng 11 năm 2026",
            "Thành tiền: 320,000 VND",
        ])
        self.assertEqual(prose["invoice_date"], "2026-11-05")
        self.assertEqual(prose["total_amount"], 320000)

        short = parse_invoice_lines([
            "Cửa hàng tiện lợi GS25",
            "09/08/26",
            "Phải trả: 75.000",
        ])
        self.assertEqual(short["invoice_date"], "2026-08-09")
        self.assertEqual(short["total_amount"], 75000)


if __name__ == "__main__":
    unittest.main()

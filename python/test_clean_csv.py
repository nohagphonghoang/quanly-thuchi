import csv
import tempfile
import unittest
from pathlib import Path

from clean_csv import clean_csv, normalize_type, parse_amount, parse_date


class CleanCsvTests(unittest.TestCase):
    def test_normalizes_vietnamese_types_and_dates(self):
        self.assertEqual(normalize_type("Thu"), "Thu")
        self.assertEqual(normalize_type("Chi phí"), "Chi")
        self.assertEqual(parse_date("30/11/2026"), "2026-11-30")

    def test_parses_vnd_grouping_and_decimal_separators(self):
        self.assertEqual(parse_amount("1.234.567 ₫"), 1234567)
        self.assertEqual(parse_amount("1,234 VND"), 1234)
        self.assertEqual(parse_amount("1.234,50"), 1235)
        self.assertEqual(parse_amount("1,234.50"), 1235)

    def test_cleans_rows_and_reports_invalid_and_duplicate_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "transactions.csv"
            with path.open("w", encoding="utf-8-sig", newline="") as output:
                writer = csv.writer(output, delimiter=";")
                writer.writerow(["Ngày", "Loại", "Số tiền", "Mô tả", "Danh mục"])
                writer.writerow(["01/11/2026", "Chi", "1.250.000", "Ăn trưa", "Ăn uống"])
                writer.writerow(["01/11/2026", "Chi", "1.250.000", "Ăn trưa", "Ăn uống"])
                writer.writerow(["ngày sai", "Thu", "500000", "Lương", "Lương"])

            result = clean_csv(str(path))

        self.assertEqual(result["summary"], {"importable": 1, "skipped": 2})
        self.assertEqual(result["rows"][0], {
            "date": "2026-11-01",
            "type": "Chi",
            "amount": 1250000,
            "description": "Ăn trưa",
            "category": "Ăn uống",
        })
        self.assertIn("trùng lặp", result["warnings"][0])

    def test_keeps_missing_category_empty_for_ml_classification(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "transactions.csv"
            path.write_text(
                "Ngày;Loại;Số tiền;Mô tả\n"
                "01/11/2026;Chi;1250000;Ăn trưa\n",
                encoding="utf-8-sig",
            )

            result = clean_csv(str(path))

        self.assertEqual(result["rows"][0]["category"], "")


if __name__ == "__main__":
    unittest.main()

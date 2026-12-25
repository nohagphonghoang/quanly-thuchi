import unittest

from finance_ml import (
    classify_batch,
    classify_category,
    detect_anomalies,
    evaluate,
    linear_forecast,
)


class FinanceMlTests(unittest.TestCase):
    def test_classifies_from_description_history(self):
        history = [
            {"description": "Ăn trưa nhà hàng", "category": "Ăn uống"},
            {"description": "Cà phê sáng", "category": "Ăn uống"},
            {"description": "Xăng xe máy", "category": "Đi lại"},
            {"description": "Gửi xe", "category": "Đi lại"},
        ]

        result = classify_category("Ăn trưa cà phê", history)

        self.assertEqual(result["category"], "Ăn uống")
        self.assertGreater(result["confidence"], 0.35)

    def test_classifies_vietnamese_without_accents(self):
        history = [
            {"description": "Ăn trưa quán cơm phở", "category": "Ăn uống"},
            {"description": "Cà phê sữa đá", "category": "Ăn uống"},
            {"description": "Đổ xăng xe máy", "category": "Đi lại"},
            {"description": "Gửi xe đi làm", "category": "Đi lại"},
        ]

        food = classify_category("an trua com pho", history)
        travel = classify_category("do xang xe may", history)

        self.assertEqual(food["category"], "Ăn uống")
        self.assertEqual(travel["category"], "Đi lại")

    def test_returns_default_category_when_no_meaningful_tokens(self):
        history = [
            {"description": "Ăn trưa quán cơm", "category": "Ăn uống"},
            {"description": "Ăn tối phở", "category": "Ăn uống"},
            {"description": "Đổ xăng", "category": "Đi lại"},
        ]

        short_res = classify_category("A B", history)
        numeric_res = classify_category("2026 12 01", history)

        self.assertEqual(short_res["category"], "Khác")
        self.assertEqual(short_res["confidence"], 0.0)
        self.assertEqual(numeric_res["category"], "Khác")
        self.assertEqual(numeric_res["confidence"], 0.0)

    def test_evaluate_deduplicates_identical_category_samples(self):
        repeated = [{"description": "Ăn uống hàng ngày", "category": "Ăn uống"}] * 20
        metrics = evaluate({"model_type": "category", "samples": repeated})
        self.assertEqual(metrics["status"], "insufficient_data")
        self.assertEqual(metrics["sample_count"], 1)
        self.assertEqual(metrics["raw_sample_count"], 20)

    def test_classify_batch_returns_ordered_predictions(self):
        history = [
            {"description": "Ăn trưa quán cơm", "category": "Ăn uống"},
            {"description": "Cà phê sữa", "category": "Ăn uống"},
            {"description": "Grab đi làm", "category": "Đi lại"},
            {"description": "Đổ xăng xe", "category": "Đi lại"},
        ]

        results = classify_batch(["Cà phê trưa", "Đổ xăng Grab"], history)

        self.assertEqual(len(results), 2)
        self.assertEqual(results[0]["category"], "Ăn uống")
        self.assertEqual(results[1]["category"], "Đi lại")

    def test_forecasts_next_expense_from_trend(self):
        result = linear_forecast([100, 110, 120, 130, 140, 150])

        self.assertEqual(result["next_month_expense"], 160)
        self.assertGreater(result["confidence"], 0.9)
        self.assertTrue(result["data_sufficient"])

    def test_forecast_reports_limitation_when_insufficient_months(self):
        result = linear_forecast([1000000, 1200000])

        self.assertFalse(result["data_sufficient"])
        self.assertLessEqual(result["confidence"], 0.45)
        self.assertTrue(bool(result["limitation"]))

    def test_detects_only_strong_category_outlier_and_filters_target_month(self):
        transactions = [
            {"transaction_id": 1, "transaction_date": "2026-09-01", "category": "Ăn uống", "amount": 100, "description": "A"},
            {"transaction_id": 2, "transaction_date": "2026-09-15", "category": "Ăn uống", "amount": 110, "description": "B"},
            {"transaction_id": 3, "transaction_date": "2026-10-05", "category": "Ăn uống", "amount": 105, "description": "C"},
            {"transaction_id": 4, "transaction_date": "2026-10-12", "category": "Ăn uống", "amount": 100, "description": "D"},
            {"transaction_id": 5, "transaction_date": "2026-11-10", "category": "Ăn uống", "amount": 1000, "description": "E"},
            {"transaction_id": 6, "transaction_date": "2026-09-20", "category": "Ăn uống", "amount": 1200, "description": "Old outlier"},
        ]

        result = detect_anomalies(transactions, target_month="2026-11")

        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["transaction_id"], 5)
        self.assertGreater(result[0]["score"], 3.5)
        self.assertNotIn(",000", result[0]["reason"])

    def test_evaluate_computes_real_metrics_for_all_models(self):
        cat_metrics = evaluate({
            "model_type": "category",
            "samples": [
                {"description": "Ăn sáng phở bò", "category": "Ăn uống"},
                {"description": "Cơm trưa văn phòng", "category": "Ăn uống"},
                {"description": "Cà phê sáng", "category": "Ăn uống"},
                {"description": "Bún chả trưa", "category": "Ăn uống"},
                {"description": "Đổ xăng xe máy", "category": "Đi lại"},
                {"description": "Grab ra sân bay", "category": "Đi lại"},
                {"description": "Gửi xe tháng", "category": "Đi lại"},
                {"description": "Taxi đi họp", "category": "Đi lại"},
            ],
        })
        self.assertEqual(cat_metrics["status"], "evaluated")
        self.assertIsNotNone(cat_metrics["macro_f1"])

        fc_metrics = evaluate({
            "model_type": "forecast",
            "series": [[100, 110, 120, 130, 140, 150]],
        })
        self.assertEqual(fc_metrics["status"], "evaluated")
        self.assertEqual(fc_metrics["mae"], 0.0)

        anom_metrics = evaluate({
            "model_type": "anomaly",
            "feedback_counts": {"correct": 3, "false_positive": 1, "pending": 2},
        })
        self.assertEqual(anom_metrics["status"], "evaluated")
        self.assertEqual(anom_metrics["precision"], 0.75)
        self.assertAlmostEqual(anom_metrics["feedback_coverage"], 0.6667, places=4)
        self.assertIn("còn nhỏ", anom_metrics["limitation"])

    def test_evaluate_category_reports_class_imbalance_and_per_class_metrics(self):
        imbalanced_samples = [
            {"description": f"Ăn trưa cơm phần món {i}", "category": "Ăn uống"}
            for i in range(12)
        ] + [
            {"description": "Đổ xăng xe máy Petrolimex", "category": "Đi lại"},
            {"description": "Đặt Grab đi công tác", "category": "Đi lại"},
            {"description": "Khám nha khoa định kỳ", "category": "Y tế"},
        ]

        metrics = evaluate({"model_type": "category", "samples": imbalanced_samples})

        self.assertEqual(metrics["status"], "evaluated")
        self.assertEqual(metrics["imbalance_level"], "severe")
        self.assertEqual(metrics["imbalance_ratio"], 12.0)
        self.assertEqual(metrics["majority_baseline_accuracy"], 0.8)
        self.assertIn("Y tế", metrics["underrepresented_classes"])
        self.assertIsNotNone(metrics["balanced_accuracy"])
        self.assertIsNotNone(metrics["weighted_f1"])
        self.assertIsNotNone(metrics["minority_f1"])
        self.assertEqual(len(metrics["per_class"]), 3)
        self.assertEqual(metrics["per_class"][0]["category"], "Ăn uống")
        self.assertEqual(metrics["per_class"][0]["support"], 12)
        self.assertIn("lệch lớp", metrics["limitation"])

    def test_evaluate_forecast_compares_against_naive_baseline(self):
        trend_metrics = evaluate({
            "model_type": "forecast",
            "series": [[100, 120, 140, 160, 180, 200]],
        })
        self.assertEqual(trend_metrics["mae"], 0.0)
        self.assertEqual(trend_metrics["naive_mae"], 20.0)
        self.assertTrue(trend_metrics["beats_naive"])

        flat_shock = evaluate({
            "model_type": "forecast",
            "series": [[100, 100, 100, 500, 500, 500]],
        })
        self.assertIsNotNone(flat_shock["naive_mae"])
        self.assertIn("beats_naive", flat_shock)


if __name__ == "__main__":
    unittest.main()

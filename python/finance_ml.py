import json
import math
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from typing import Any


STOP_WORDS = {
    "and", "the", "for", "from", "to", "of", "a", "an", "in",
    "va", "voi", "cho", "tai", "khoan", "ngay", "thanh", "toan",
}


def strip_accents(value: str) -> str:
    replaced = value.replace("đ", "d").replace("Đ", "D")
    normalized = unicodedata.normalize("NFKD", replaced)
    return "".join(char for char in normalized if not unicodedata.combining(char))


def tokenize(value: str) -> list[str]:
    raw_tokens = re.findall(r"[^\W_]+", value.casefold(), flags=re.UNICODE)
    result: list[str] = []
    for token in raw_tokens:
        if len(token) <= 1 or token.isdigit():
            continue
        ascii_token = strip_accents(token)
        if token in STOP_WORDS or ascii_token in STOP_WORDS:
            continue
        result.append(token)
        if ascii_token != token and len(ascii_token) > 1:
            result.append(ascii_token)
    return result


def _build_nb_model(history: list[dict[str, Any]]) -> dict[str, Any] | None:
    samples = [
        (tokenize(str(row.get("description", ""))), str(row.get("category", "")).strip())
        for row in history
        if str(row.get("category", "")).strip()
    ]
    if not samples:
        return None

    category_counts: Counter[str] = Counter()
    category_tokens: defaultdict[str, Counter[str]] = defaultdict(Counter)
    vocabulary: set[str] = set()
    for tokens, category in samples:
        category_counts[category] += 1
        category_tokens[category].update(tokens)
        vocabulary.update(tokens)

    return {
        "total_samples": len(samples),
        "category_counts": category_counts,
        "category_tokens": category_tokens,
        "vocabulary_size": max(len(vocabulary), 1),
    }


def _predict_nb(description: str, model: dict[str, Any] | None) -> dict[str, Any]:
    if model is None:
        return {
            "category": "Khác",
            "confidence": 0.0,
            "explanation": "Chưa đủ dữ liệu lịch sử để phân loại tự động.",
        }

    query_tokens = tokenize(description)
    if not query_tokens:
        return {
            "category": "Khác",
            "confidence": 0.0,
            "explanation": "Mô tả chưa có từ khóa đủ rõ để phân loại tự động; dùng danh mục Khác.",
        }
    category_counts: Counter[str] = model["category_counts"]
    category_tokens: defaultdict[str, Counter[str]] = model["category_tokens"]
    total_samples: int = model["total_samples"]
    vocab_size: int = model["vocabulary_size"]

    scores: dict[str, float] = {}
    for category, category_count in category_counts.items():
        token_counts = category_tokens[category]
        denominator = sum(token_counts.values()) + vocab_size
        score = math.log(category_count / total_samples)
        for token in query_tokens:
            score += math.log((token_counts[token] + 1) / denominator)
        scores[category] = score

    maximum = max(scores.values())
    weights = {category: math.exp(score - maximum) for category, score in scores.items()}
    weight_sum = sum(weights.values())
    probabilities = {
        category: weight / weight_sum
        for category, weight in weights.items()
    }
    category = max(probabilities, key=probabilities.get)
    confidence = probabilities[category]
    if confidence < 0.35:
        category = "Khác"
        confidence = 0.0
        explanation = "Điểm phân loại không đủ tin cậy; dùng danh mục Khác."
    else:
        matched = sorted(set(query_tokens) & set(category_tokens[category]))
        keyword = ", ".join(matched[:3])
        explanation = (
            "Danh mục phù hợp nhất từ dữ liệu huấn luyện & lịch sử"
            + (f" theo từ khóa: {keyword}." if keyword else ".")
        )
    return {
        "category": category,
        "confidence": round(confidence, 4),
        "explanation": explanation,
    }


def classify_category(description: str, history: list[dict[str, Any]]) -> dict[str, Any]:
    model = _build_nb_model(history)
    return _predict_nb(description, model)


def classify_batch(descriptions: list[str], history: list[dict[str, Any]]) -> list[dict[str, Any]]:
    model = _build_nb_model(history)
    return [_predict_nb(str(description), model) for description in descriptions]


def linear_forecast(values: list[float]) -> dict[str, Any]:
    clean_values = [float(value) for value in values if math.isfinite(float(value))]
    if not clean_values:
        return {
            "next_month_expense": 0,
            "confidence": 0.0,
            "data_points": 0,
            "data_sufficient": False,
            "method": "Không đủ dữ liệu",
            "explanation": "Chưa có dữ liệu chi tiêu các tháng hoàn chỉnh để dự báo.",
            "limitation": "Cần ít nhất 3 tháng dữ liệu lịch sử để hồi quy xu hướng đáng tin cậy.",
        }
    if len(clean_values) == 1:
        return {
            "next_month_expense": round(clean_values[0], 2),
            "confidence": 0.25,
            "data_points": 1,
            "data_sufficient": False,
            "method": "Trung bình lịch sử",
            "explanation": "Chỉ có 1 tháng dữ liệu nên tạm dùng chính giá trị tháng đó.",
            "limitation": "Dữ liệu quá ít (1 tháng); dự báo chỉ mang tính tham khảo sơ bộ.",
        }

    count = len(clean_values)
    x_mean = (count - 1) / 2
    y_mean = sum(clean_values) / count
    denominator = sum((index - x_mean) ** 2 for index in range(count))
    slope = (
        sum((index - x_mean) * (value - y_mean) for index, value in enumerate(clean_values))
        / denominator
    )
    intercept = y_mean - slope * x_mean
    prediction = max(0.0, intercept + slope * count)
    residuals = [
        value - (intercept + slope * index)
        for index, value in enumerate(clean_values)
    ]
    rmse = math.sqrt(sum(value ** 2 for value in residuals) / count)
    relative_error = rmse / max(y_mean, 1.0)
    base_confidence = max(0.2, min(0.95, 1.0 - relative_error))
    if count < 3:
        confidence = min(base_confidence, 0.45)
        limitation = f"Mới có {count} tháng dữ liệu hoàn chỉnh; nên có tối thiểu 3–6 tháng để giảm sai số."
    else:
        confidence = base_confidence
        limitation = ""
    return {
        "next_month_expense": round(prediction, 2),
        "confidence": round(confidence, 4),
        "data_points": count,
        "data_sufficient": count >= 3,
        "method": "Hồi quy tuyến tính",
        "explanation": (
            f"Dự báo từ xu hướng chi tiêu {count} tháng hoàn chỉnh gần nhất;"
            f" độ tin cậy {round(confidence * 100, 1)}%."
        ),
        "limitation": limitation,
    }


def detect_anomalies(
    transactions: list[dict[str, Any]],
    target_month: str | None = None,
) -> list[dict[str, Any]]:
    grouped: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for transaction in transactions:
        try:
            amount = float(transaction.get("amount", 0))
        except (TypeError, ValueError):
            continue
        if amount <= 0:
            continue
        category = str(transaction.get("category", "Khác")).strip() or "Khác"
        grouped[category].append({**transaction, "amount": amount})

    anomalies: list[dict[str, Any]] = []
    for category, rows in grouped.items():
        if len(rows) < 4:
            continue
        amounts = sorted(row["amount"] for row in rows)
        middle = len(amounts) // 2
        median = (
            amounts[middle]
            if len(amounts) % 2
            else (amounts[middle - 1] + amounts[middle]) / 2
        )
        deviations = sorted(abs(amount - median) for amount in amounts)
        deviation_middle = len(deviations) // 2
        mad = (
            deviations[deviation_middle]
            if len(deviations) % 2
            else (deviations[deviation_middle - 1] + deviations[deviation_middle]) / 2
        )
        scale = max(mad * 1.4826, median * 0.1, 1.0)
        for row in rows:
            tx_date = str(row.get("transaction_date", ""))
            if target_month and tx_date and not tx_date.startswith(target_month):
                continue
            score = abs(row["amount"] - median) / scale
            if score < 3.5 or row["amount"] <= median * 1.5:
                continue
            confidence = min(0.99, score / 5)
            formatted_median = f"{round(median):,}".replace(",", ".")
            anomalies.append({
                "transaction_id": row.get("transaction_id"),
                "description": str(row.get("description", "")),
                "amount": row["amount"],
                "category": category,
                "score": round(score, 4),
                "confidence": round(confidence, 4),
                "reason": (
                    f"Số tiền cao bất thường trong danh mục {category} "
                    f"(gấp {round(row['amount'] / max(median, 1.0), 1)} lần mức trung vị {formatted_median} đ)."
                ),
            })
    return sorted(anomalies, key=lambda item: (item["confidence"], item["score"]), reverse=True)[:10]


def evaluate_category_model(samples: list[dict[str, Any]]) -> dict[str, Any]:
    raw_clean = [
        {"description": str(row.get("description", "")).strip(), "category": str(row.get("category", "")).strip()}
        for row in samples
        if str(row.get("description", "")).strip() and str(row.get("category", "")).strip()
    ]
    seen_pairs: set[tuple[str, str]] = set()
    clean: list[dict[str, str]] = []
    for row in raw_clean:
        key = (strip_accents(row["description"].casefold()), row["category"])
        if key in seen_pairs:
            continue
        seen_pairs.add(key)
        clean.append(row)

    n = len(clean)
    classes = sorted({row["category"] for row in clean})
    if n < 6 or len(classes) < 2:
        return {
            "algorithm": "multinomial_naive_bayes",
            "status": "insufficient_data",
            "raw_sample_count": len(raw_clean),
            "sample_count": n,
            "class_count": len(classes),
            "accuracy": None,
            "balanced_accuracy": None,
            "macro_f1": None,
            "weighted_f1": None,
            "minority_f1": None,
            "majority_baseline_accuracy": None,
            "imbalance_ratio": None,
            "imbalance_level": None,
            "underrepresented_classes": [],
            "per_class": [],
            "limitation": "Cần tối thiểu 6 mẫu duy nhất thuộc ít nhất 2 danh mục để đánh giá kiểm thử chéo.",
        }

    folds = min(5, n)
    fold_buckets: list[list[dict[str, str]]] = [[] for _ in range(folds)]
    by_class: defaultdict[str, list[dict[str, str]]] = defaultdict(list)
    for row in clean:
        by_class[row["category"]].append(row)
    cursor = 0
    for cls in classes:
        for row in by_class[cls]:
            fold_buckets[cursor % folds].append(row)
            cursor += 1

    tp: Counter[str] = Counter()
    fp: Counter[str] = Counter()
    fn: Counter[str] = Counter()
    correct = 0

    for fold in range(folds):
        test_set = fold_buckets[fold]
        train_set = [item for idx, bucket in enumerate(fold_buckets) if idx != fold for item in bucket]
        model = _build_nb_model(train_set)
        for item in test_set:
            pred = _predict_nb(item["description"], model)["category"]
            actual = item["category"]
            if pred == actual:
                correct += 1
                tp[actual] += 1
            else:
                fp[pred] += 1
                fn[actual] += 1

    supports = {cls: len(by_class[cls]) for cls in classes}
    max_support = max(supports.values())
    min_support = min(supports.values())
    imbalance_ratio = round(max_support / max(min_support, 1), 2)
    if imbalance_ratio >= 4.0:
        imbalance_level = "severe"
    elif imbalance_ratio >= 2.0:
        imbalance_level = "moderate"
    else:
        imbalance_level = "balanced"

    majority_baseline_accuracy = round(max_support / n, 4)
    underrepresented_classes = [cls for cls in classes if supports[cls] < 2]
    avg_support = n / len(classes)

    f1_scores: list[float] = []
    recalls: list[float] = []
    minority_f1_scores: list[float] = []
    weighted_f1_sum = 0.0
    per_class: list[dict[str, Any]] = []

    for cls in classes:
        support = supports[cls]
        precision = tp[cls] / (tp[cls] + fp[cls]) if (tp[cls] + fp[cls]) > 0 else 0.0
        recall = tp[cls] / (tp[cls] + fn[cls]) if (tp[cls] + fn[cls]) > 0 else 0.0
        f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
        f1_scores.append(f1)
        recalls.append(recall)
        weighted_f1_sum += f1 * support
        if support < avg_support:
            minority_f1_scores.append(f1)
        per_class.append({
            "category": cls,
            "support": support,
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(f1, 4),
        })

    per_class.sort(key=lambda item: (-item["support"], item["category"]))

    accuracy = round(correct / n, 4)
    balanced_accuracy = round(sum(recalls) / len(recalls), 4) if recalls else 0.0
    macro_f1 = round(sum(f1_scores) / len(f1_scores), 4) if f1_scores else 0.0
    weighted_f1 = round(weighted_f1_sum / n, 4) if n > 0 else 0.0
    minority_f1 = (
        round(sum(minority_f1_scores) / len(minority_f1_scores), 4)
        if minority_f1_scores else None
    )

    limitations: list[str] = []
    if n < 30:
        limitations.append("Số mẫu duy nhất nhỏ (< 30); chỉ số đánh giá có thể biến động khi có thêm dữ liệu.")
    if imbalance_level != "balanced":
        limitations.append(
            f"Dữ liệu lệch lớp ({imbalance_level}, tỷ lệ {imbalance_ratio}:1); nên ưu tiên Macro F1 và Balanced Accuracy thay vì Accuracy thuần."
        )
    if underrepresented_classes:
        limitations.append(
            f"Có {len(underrepresented_classes)} danh mục chỉ có 1 mẫu duy nhất ({', '.join(underrepresented_classes[:3])}) nên không thể đánh giá đủ trong CV."
        )
    if accuracy <= majority_baseline_accuracy:
        limitations.append(
            f"Accuracy ({round(accuracy * 100, 1)}%) chưa vượt baseline lớp đa số ({round(majority_baseline_accuracy * 100, 1)}%)."
        )

    return {
        "algorithm": "multinomial_naive_bayes",
        "status": "evaluated",
        "folds": folds,
        "raw_sample_count": len(raw_clean),
        "sample_count": n,
        "class_count": len(classes),
        "accuracy": accuracy,
        "balanced_accuracy": balanced_accuracy,
        "macro_f1": macro_f1,
        "weighted_f1": weighted_f1,
        "minority_f1": minority_f1,
        "majority_baseline_accuracy": majority_baseline_accuracy,
        "imbalance_ratio": imbalance_ratio,
        "imbalance_level": imbalance_level,
        "underrepresented_classes": underrepresented_classes,
        "per_class": per_class,
        "limitation": " ".join(limitations),
    }


def evaluate_forecast_model(series_list: list[list[float]]) -> dict[str, Any]:
    abs_errors: list[float] = []
    sq_errors: list[float] = []
    pct_errors: list[float] = []
    naive_abs_errors: list[float] = []
    used_series = 0

    for raw_series in series_list:
        values = [float(v) for v in raw_series if math.isfinite(float(v)) and float(v) >= 0]
        if len(values) < 4:
            continue
        used_series += 1
        for split in range(3, len(values)):
            history = values[max(0, split - 6):split]
            actual = values[split]
            predicted = float(linear_forecast(history)["next_month_expense"])
            err = abs(actual - predicted)
            abs_errors.append(err)
            sq_errors.append(err ** 2)
            naive_abs_errors.append(abs(actual - history[-1]))
            if actual > 0:
                pct_errors.append(err / actual)

    if not abs_errors:
        return {
            "algorithm": "linear_regression_ols",
            "status": "insufficient_data",
            "series_count": used_series,
            "evaluations": 0,
            "mae": None,
            "rmse": None,
            "mape": None,
            "naive_mae": None,
            "beats_naive": None,
            "limitation": "Cần ít nhất 1 chuỗi lịch sử có từ 4 tháng trở lên để backtest dự báo.",
        }

    mae = round(sum(abs_errors) / len(abs_errors), 2)
    rmse = round(math.sqrt(sum(sq_errors) / len(sq_errors)), 2)
    mape = round(sum(pct_errors) / len(pct_errors), 4) if pct_errors else None
    naive_mae = round(sum(naive_abs_errors) / len(naive_abs_errors), 2)
    beats_naive = mae < naive_mae
    limitation = (
        "Mô hình tuyến tính đơn biến không nắm bắt đột biến bất thường; kết hợp với phân lớp định kỳ/mùa vụ."
    )
    if not beats_naive:
        limitation += " Trên tập backtest hiện tại, sai số OLS chưa thấp hơn baseline tháng liền trước."
    return {
        "algorithm": "linear_regression_ols",
        "status": "evaluated",
        "series_count": used_series,
        "evaluations": len(abs_errors),
        "mae": mae,
        "rmse": rmse,
        "mape": mape,
        "naive_mae": naive_mae,
        "beats_naive": beats_naive,
        "limitation": limitation,
    }


def evaluate_anomaly_model(feedback_counts: dict[str, Any]) -> dict[str, Any]:
    confirmed = int(feedback_counts.get("correct", 0) or 0)
    false_positive = int(feedback_counts.get("false_positive", 0) or 0)
    pending = int(feedback_counts.get("pending", 0) or 0)
    evaluated = confirmed + false_positive
    total_alerts = evaluated + pending
    feedback_coverage = round(evaluated / total_alerts, 4) if total_alerts > 0 else 0.0
    if evaluated == 0:
        return {
            "algorithm": "modified_zscore_mad",
            "status": "insufficient_feedback",
            "confirmed": confirmed,
            "false_positive": false_positive,
            "pending": pending,
            "evaluated_count": 0,
            "feedback_coverage": feedback_coverage,
            "precision": None,
            "limitation": "Chưa có phản hồi Đúng/Sai từ người dùng để tính Precision thực tế.",
        }
    precision = round(confirmed / evaluated, 4)
    limitation = "Precision tính trên cảnh báo đã phản hồi; chưa đo được Recall do không có nhãn đầy đủ cho giao dịch bình thường."
    if evaluated < 5:
        limitation += f" Số lượng phản hồi còn nhỏ ({evaluated} cảnh báo), độ bất định cao."
    return {
        "algorithm": "modified_zscore_mad",
        "status": "evaluated",
        "confirmed": confirmed,
        "false_positive": false_positive,
        "pending": pending,
        "evaluated_count": evaluated,
        "feedback_coverage": feedback_coverage,
        "precision": precision,
        "limitation": limitation,
    }


def analyze(payload: dict[str, Any]) -> dict[str, Any]:
    forecast = linear_forecast(payload.get("monthly_expenses", []))
    target_month = payload.get("target_month")
    anomalies = detect_anomalies(
        payload.get("transactions", []),
        target_month=str(target_month) if target_month else None,
    )
    return {"forecast": forecast, "anomalies": anomalies}


def evaluate(payload: dict[str, Any]) -> dict[str, Any]:
    model_type = str(payload.get("model_type", ""))
    if model_type == "category":
        return evaluate_category_model(payload.get("samples", []))
    if model_type == "forecast":
        return evaluate_forecast_model(payload.get("series", []))
    if model_type == "anomaly":
        return evaluate_anomaly_model(payload.get("feedback_counts", {}))
    raise ValueError("model_type không hợp lệ (chỉ hỗ trợ category, forecast, anomaly).")


def main() -> int:
    allowed_modes = {"classify", "classify_batch", "analyze", "evaluate"}
    if len(sys.argv) != 2 or sys.argv[1] not in allowed_modes:
        print("Cách dùng: finance_ml.py <classify|classify_batch|analyze|evaluate>", file=sys.stderr)
        return 2
    try:
        if hasattr(sys.stdin, "reconfigure"):
            sys.stdin.reconfigure(encoding="utf-8")
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")
        if hasattr(sys.stderr, "reconfigure"):
            sys.stderr.reconfigure(encoding="utf-8")
        payload = json.load(sys.stdin)
        if not isinstance(payload, dict):
            raise ValueError("Dữ liệu đầu vào phải là JSON object.")
        mode = sys.argv[1]
        if mode == "classify":
            result = classify_category(
                str(payload.get("description", "")),
                payload.get("history", []),
            )
        elif mode == "classify_batch":
            result = {
                "results": classify_batch(
                    payload.get("descriptions", []),
                    payload.get("history", []),
                )
            }
        elif mode == "evaluate":
            result = evaluate(payload)
        else:
            result = analyze(payload)
    except (json.JSONDecodeError, TypeError, ValueError) as error:
        print(f"Dữ liệu ML không hợp lệ: {error}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

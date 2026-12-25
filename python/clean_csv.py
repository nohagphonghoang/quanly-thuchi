import csv
import json
import re
import sys
import unicodedata
from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any


ALIASES = {
    "date": {"date", "transaction_date", "ngay", "ngay_giao_dich", "ngay_thang"},
    "type": {"type", "transaction_type", "loai", "loai_giao_dich", "thu_chi"},
    "amount": {"amount", "so_tien", "thanh_tien", "gia_tri"},
    "description": {"description", "mo_ta", "noi_dung", "ten_giao_dich", "ghi_chu"},
    "category": {"category", "danh_muc", "nhom"},
}


def normalize_text(value: str) -> str:
    replaced = value.strip().lstrip("\ufeff").replace("đ", "d").replace("Đ", "D")
    normalized = unicodedata.normalize("NFKD", replaced)
    ascii_only = "".join(char for char in normalized if not unicodedata.combining(char))
    return re.sub(r"[^a-zA-Z0-9]+", "_", ascii_only).strip("_").lower()


def parse_date(value: str) -> str:
    value = value.strip()
    for date_format in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y"):
        try:
            return datetime.strptime(value, date_format).date().isoformat()
        except ValueError:
            continue
    raise ValueError("ngày không đúng định dạng")


def _normalize_numeric_string(raw: str) -> str:
    if not raw or raw[0] in ".," or raw[-1] in ".,":
        raise ValueError("số tiền không hợp lệ")
    if re.search(r"[.,]{2,}", raw):
        raise ValueError("số tiền không hợp lệ")

    has_dot = "." in raw
    has_comma = "," in raw
    if not has_dot and not has_comma:
        return raw

    if has_dot and has_comma:
        last_sep_idx = max(raw.rfind("."), raw.rfind(","))
        int_part = raw[:last_sep_idx]
        frac_part = raw[last_sep_idx + 1:]
        other_sep = "," if raw[last_sep_idx] == "." else "."
        if raw[last_sep_idx] in int_part:
            raise ValueError("số tiền không hợp lệ")
        groups = int_part.split(other_sep)
        if not (1 <= len(groups[0]) <= 3 and all(len(group) == 3 for group in groups[1:])):
            raise ValueError("số tiền không hợp lệ")
        return "".join(groups) + "." + frac_part

    sep = "." if has_dot else ","
    parts = raw.split(sep)
    if len(parts) > 2:
        if 1 <= len(parts[0]) <= 3 and all(len(group) == 3 for group in parts[1:]):
            return "".join(parts)
        raise ValueError("số tiền không hợp lệ")

    left, right = parts
    if len(right) == 3 and 1 <= len(left) <= 3:
        return left + right
    return left + "." + right


def parse_amount(value: str) -> int:
    value = re.sub(r"(?i)vnd", "", value.strip())
    value = value.replace("₫", "").replace("đ", "").replace("Đ", "")
    value = re.sub(r"\s+", "", value)
    if not re.fullmatch(r"[+-]?[0-9.,]+", value):
        raise ValueError("số tiền không hợp lệ")

    sign = -1 if value.startswith("-") else 1
    value = _normalize_numeric_string(value.lstrip("+-"))

    try:
        amount = Decimal(value).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    except InvalidOperation as error:
        raise ValueError("số tiền không hợp lệ") from error
    result = int(amount) * sign
    if result <= 0 or result > 999_999_999_999_999:
        raise ValueError("số tiền phải từ 1 đến 999999999999999")
    return result


def normalize_type(value: str) -> str:
    kind = normalize_text(value)
    if kind in {"thu", "income", "in", "credit"} or kind.startswith("thu_"):
        return "Thu"
    if kind in {"chi", "expense", "out", "debit"} or kind.startswith("chi_"):
        return "Chi"
    if kind in {"transfer", "chuyen_vi", "chuyen_tien", "chuyen_khoan_noi_bo"}:
        raise ValueError("bỏ qua giao dịch chuyển ví nội bộ (Transfer)")
    raise ValueError("loại giao dịch phải là Thu/Income hoặc Chi/Expense")


def clean_csv(path: str) -> dict[str, Any]:
    warnings: list[str] = []
    rows: list[dict[str, Any]] = []
    seen: set[tuple[str, str, int, str, str]] = set()

    with Path(path).open("r", encoding="utf-8-sig", newline="") as source:
        sample = source.read(4096)
        source.seek(0)
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        except csv.Error:
            dialect = csv.excel
        reader = csv.DictReader(source, dialect=dialect)
        if not reader.fieldnames:
            raise ValueError("CSV chưa có hàng tiêu đề.")

        columns: dict[str, str] = {}
        for heading in reader.fieldnames:
            normalized = normalize_text(heading or "")
            for field, names in ALIASES.items():
                if normalized in names:
                    columns[field] = heading
                    break
        missing = [field for field in ("date", "type", "amount") if field not in columns]
        if missing:
            raise ValueError("Thiếu cột bắt buộc: " + ", ".join(missing))

        for line_number, raw in enumerate(reader, start=2):
            try:
                date = parse_date(raw.get(columns["date"], "") or "")
                kind = normalize_type(raw.get(columns["type"], "") or "")
                amount = parse_amount(raw.get(columns["amount"], "") or "")
                description = (raw.get(columns.get("description", ""), "") or "").strip()
                category = (raw.get(columns.get("category", ""), "") or "").strip()
                if not description:
                    raise ValueError("thiếu mô tả giao dịch")
                if len(description) > 255:
                    description = description[:255]
                if len(category) > 100:
                    category = category[:100]
                key = (date, kind, amount, description.casefold(), category.casefold())
                if key in seen:
                    warnings.append(f"Dòng {line_number}: bỏ qua giao dịch trùng lặp.")
                    continue
                seen.add(key)
                rows.append({
                    "date": date,
                    "type": kind,
                    "amount": amount,
                    "description": description,
                    "category": category,
                })
            except (TypeError, ValueError) as error:
                warnings.append(f"Dòng {line_number}: {error}.")

    return {
        "rows": rows,
        "warnings": warnings,
        "summary": {"importable": len(rows), "skipped": len(warnings)},
    }


def main() -> int:
    if len(sys.argv) != 2:
        print("Cách dùng: clean_csv.py <file.csv>", file=sys.stderr)
        return 2
    try:
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")
        if hasattr(sys.stderr, "reconfigure"):
            sys.stderr.reconfigure(encoding="utf-8")
        result = clean_csv(sys.argv[1])
    except (OSError, UnicodeError, csv.Error, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

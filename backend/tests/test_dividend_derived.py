import copy
import csv
from datetime import date, timedelta
from io import BytesIO, StringIO
from zipfile import ZipFile

import pytest

from backend.dividend_derived import derive_yields, parse_ft_pair, parse_fred_pair


def pair(count=800, dividend_day=300):
    prices, totals = {}, {}
    total, previous = 1000, 100
    for i in range(count):
        day = (date(2023, 1, 1) + timedelta(days=i)).isoformat()
        price = 100 if i < 350 else 200
        total *= (price + (2 if i == dividend_day else 0)) / previous
        prices[day], totals[day] = price, total
        previous = price
    return prices, totals


def test_known_dividend_full_year_window_current_price_and_tr_scale():
    prices, totals = pair()
    rows = derive_yields(prices, totals)
    assert rows[0] == {"time": "2024-01-01", "value": 1, "approximate": True}
    assert rows[-1]["value"] == 0  # cash dividend has rolled out of 365-day window
    assert rows == derive_yields(prices, {key: value * 7 for key, value in totals.items()})
    with pytest.raises(ValueError):
        derive_yields(dict(list(prices.items())[:365]), dict(list(totals.items())[:365]))


@pytest.mark.parametrize("problem", ["missing_leg", "negative_dividend", "long_gap"])
def test_incomplete_or_inconsistent_window_stays_empty_then_recovers(problem):
    prices, totals = pair()
    stamp = "2024-02-05"
    if problem == "missing_leg":
        totals.pop(stamp)
    elif problem == "negative_dividend":
        totals[stamp] *= .9
    else:
        for i in range(20):
            key = (date.fromisoformat(stamp) + timedelta(days=i)).isoformat()
            prices.pop(key); totals.pop(key)
    rows = derive_yields(prices, totals)
    assert rows[0]["value"] == 1
    assert any(row["value"] is None for row in rows)
    assert rows[-1]["value"] == 0


def test_rounding_residuals_are_not_clipped_day_by_day():
    prices, _ = pair(400, dividend_day=-1)
    totals = {key: value * 1.5 + (.004 if i % 2 else -.004) for i, (key, value) in enumerate(prices.items())}
    rows = derive_yields(prices, totals)
    assert max(row["value"] for row in rows) < .01


def test_ft_checks_identity_and_alignment():
    prices, totals = pair(400)
    payload = {"Dates": list(prices), "Elements": [
        {"Symbol": issue, "DisplaySymbol": symbol, "Currency": "CNY", "Status": 1,
         "ComponentSeries": [{"Type": "Close", "Values": list(values.values())}]}
        for issue, symbol, values in [("595992379", "SPCLLHCP", prices), ("596018877", "SPCLLHCT", totals)]
    ]}
    assert parse_ft_pair(payload)[-1]["value"] == 1
    wrong = copy.deepcopy(payload)
    wrong["Elements"][1]["Currency"] = "USD"
    with pytest.raises(ValueError):
        parse_ft_pair(wrong)
    wrong = copy.deepcopy(payload)
    wrong["Elements"][1]["ComponentSeries"][0]["Values"].pop()
    with pytest.raises(ValueError):
        parse_ft_pair(wrong)


def test_fred_plain_csv_and_split_zip_are_equivalent_and_check_identity():
    prices, totals = pair(400)
    full = StringIO()
    writer = csv.writer(full)
    writer.writerow(["observation_date", "NASDAQCOM", "NASDAQXCMP"])
    for key in prices:
        writer.writerow([key, prices[key], totals[key]])
    expected = parse_fred_pair(full.getvalue().encode())
    content = BytesIO()
    with ZipFile(content, "w") as archive:
        for code, values in [("NASDAQCOM", prices), ("NASDAQXCMP", totals)]:
            archive.writestr(code + ".csv", "observation_date," + code + "\n" + "\n".join(f"{key},{value}" for key, value in values.items()))
    assert parse_fred_pair(content.getvalue()) == expected
    with pytest.raises(ValueError):
        parse_fred_pair(full.getvalue().replace("NASDAQXCMP", "WRONG").encode())

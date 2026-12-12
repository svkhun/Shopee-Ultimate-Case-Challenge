"""Exercise the public API and reproduce the saved evaluation without refitting."""

import platform
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split

from main import app, ml_engine
from src.model_engine import EVALUATION_THRESHOLD, calculate_risk_tier


class PrototypeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.addClassCleanup(cls.client.close)

    def post(self, path, **payload):
        response = self.client.post("/api/" + path, json=payload)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_health_and_demo(self):
        health = self.client.get("/health").json()
        self.assertTrue(health["ml_model_loaded"])
        self.assertIn(platform.python_version(), health["runtime"])
        for url in ("/", "/static/app.js", "/static/styles.css", "/docs"):
            self.assertEqual(self.client.get(url).status_code, 200)

    def test_saved_model_on_synthetic_holdout(self):
        orders = pd.read_csv("data/shopee_cod_orders_example.csv")
        cod = orders[orders.payment_method == "COD"]
        train, test = train_test_split(
            cod, test_size=0.2, stratify=cod.is_failed_delivery, random_state=42
        )
        self.assertEqual(test.buyer_id.isin(train.buyer_id).sum(), 2395)
        actual = test.is_failed_delivery
        probability = ml_engine.model.predict_proba(test[ml_engine.model.feature_names_in_])[:, 1]
        metrics = self.client.get("/api/model/summary").json()["evaluation"]
        self.assertEqual(len(test), 3500)
        self.assertEqual(metrics["test_sample_size"], len(test))
        self.assertEqual(metrics["roc_auc"], round(roc_auc_score(actual, probability), 4))
        self.assertEqual(metrics["pr_auc"], round(average_precision_score(actual, probability), 4))
        self.assertEqual(metrics["brier_score"], round(brier_score_loss(actual, probability), 5))
        self.assertEqual(metrics["operating_decision_threshold"], EVALUATION_THRESHOLD)
        matrix = confusion_matrix(actual, probability >= EVALUATION_THRESHOLD)
        self.assertEqual(matrix.tolist(), [[3283, 126], [41, 50]])
        keys = ("true_negatives", "false_positives", "false_negatives", "true_positives")
        self.assertEqual(metrics["confusion_matrix"], dict(zip(keys, matrix.ravel())))

    def test_tier_boundaries_and_deposits(self):
        for score, tier, deposit in (
            (29.9, "REPEATED_HIGH_RISK", 555),
            (30, "HIGH_RISK", 370),
            (49.9, "HIGH_RISK", 370),
            (50, "MEDIUM_RISK", 0),
            (79.9, "MEDIUM_RISK", 0),
            (80, "LOW_RISK", 0),
        ):
            with self.subTest(score=score):
                policy = calculate_risk_tier(score, 1850)
                self.assertEqual(policy["tier"], tier)
                self.assertEqual(policy["deposit_amount_thb"], deposit)

    def test_probability_adjustments_are_separate_from_evaluation(self):
        for probability, prior, expected in (
            (0.009, 79, 80), (0.01, 79, 79), (0.15, 50, 50), (0.20, 50, 50),
            (0.21, 50, 47), (0.35, 50, 47), (0.36, 50, 44), (0.40, 2, 5), (0.0, 100, 99),
        ):
            with self.subTest(probability=probability, prior=prior):
                output = np.array([[1 - probability, probability]])
                with patch.object(ml_engine.model, "predict_proba", return_value=output):
                    result = self.post("predict/risk", buyer_reliability_score=prior)
                self.assertEqual(result["reliability_score"], expected)
                self.assertEqual(result["risk_tier"], calculate_risk_tier(expected)["tier"])

    def test_readme_checkout(self):
        order = self.post(
            "predict/risk", buyer_reliability_score=42,
            buyer_consecutive_failed_cods=2, order_amount_thb=1850,
        )
        self.assertEqual(order["risk_tier"], "HIGH_RISK")
        self.assertEqual(order["deposit_amount_thb"], 370)

    def test_feedback_limits_and_consecutive_returns(self):
        for start, event, score, failures in (
            (75, "DELIVERED", 83, 0), (98, "DELIVERED", 100, 0),
            (18, "RETURNED_TO_ORIGIN", 0, 11), (65, "RTO", 45, 11),
            (60, "IN_TRANSIT", 60, 10),
        ):
            with self.subTest(event=event, start=start):
                result = self.post(
                    "orders/simulate-feedback", current_score=start, current_consecutive_failed=10,
                    delivery_event=event, order_amount_thb=2600,
                )
                self.assertEqual(result["new_score"], score)
                self.assertEqual(result["score_delta"], score - start)
                self.assertEqual(result["new_consecutive_failures"], failures)
                self.assertEqual(result["current_policy_action"], calculate_risk_tier(score, 2600)["action"])
                self.post("predict/risk", buyer_reliability_score=score, buyer_consecutive_failed_cods=failures)

    def test_seller_checks(self):
        self.assertFalse(self.post("orders/easysell-check", buyer_score=39, order_amount_thb=3000)["is_suspicious_order"])
        flagged = self.post(
            "orders/easysell-check", buyer_score=39, order_amount_thb=3001,
            phone_verified=False, address_changed=True,
        )
        self.assertTrue(flagged["is_suspicious_order"])
        self.assertEqual(len(flagged["fraud_flags"]), 2)

    def test_dataset_sample_and_download(self):
        summary = self.client.get("/api/eda/metrics").json()
        for method, count in (("cod", 17500), ("prepaid", 32500)):
            query = f"/api/dataset/sample?payment_method={method}&limit=4"
            data = self.client.get(query).json()
            self.assertEqual(summary["dataset_metrics"][method + "_order_count"], count)
            self.assertEqual(data["total_records_in_dataset"], count)
            self.assertEqual(len(data["records"]), 4)
            self.assertEqual({r["payment_method"] for r in data["records"]}, {method.upper()})
            self.assertEqual(data, self.client.get(query).json())
        download = self.client.get("/api/dataset/download")
        self.assertEqual(download.content, Path("data/shopee_cod_orders_example.csv").read_bytes())

    def test_invalid_inputs(self):
        for query in ("limit=-1", "limit=0", "limit=101", "payment_method=unknown"):
            self.assertEqual(self.client.get("/api/dataset/sample?" + query).status_code, 422)
        for path, payload in (
            ("orders/easysell-check", {"buyer_score": 101}),
            ("orders/easysell-check", {"order_amount_thb": -1}),
            ("predict/risk", {"buyer_reliability_score": -1}),
            ("predict/risk", {"order_amount_thb": "inf"}),
            ("orders/simulate-feedback", {"current_score": 101}),
        ):
            self.assertEqual(self.client.post("/api/" + path, json=payload).status_code, 422)

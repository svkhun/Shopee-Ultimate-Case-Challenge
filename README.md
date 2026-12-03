# Shopee Ultimate Case Challenge (SUCC)

Smart COD Reliability System is a case-study prototype for cash-on-delivery (COD) orders in Thailand. It estimates the risk of a failed delivery and uses the buyer’s reliability score to decide when to offer standard COD, suggest a delivery window, or request a deposit. The web demo lets you change a buyer profile, see the checkout policy, and simulate what happens to the score after delivery. All orders, payments, and delivery events in the demo are simulated.

## Run locally

From the repository root, use PowerShell and Python 3.11. The project specifies Python 3.11.9 and includes the datasets and trained model. The scikit-learn version below matches the saved model.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt "scikit-learn==1.9.0"
.\.venv\Scripts\python.exe -m uvicorn main:app --port 8000
```

Open the [web demo](http://127.0.0.1:8000/) and select **Simulator** to try the Grade A–D presets. The **Dataset** tab lets you filter sample orders by payment method and download the CSV. You can also inspect requests and responses in the [interactive API docs](http://127.0.0.1:8000/docs).

## How checkout decisions work

The calibrated Random Forest predicts the probability of a failed COD delivery from buyer history and order details. The scoring engine starts with the buyer’s existing reliability score. It subtracts 6 points for a failure probability above 35%, subtracts 3 for a probability above 20% through 35%, and adds 1 below 1%. Otherwise it keeps the existing score. It limits the resulting checkout score to 5–99 and applies the following policy. [Scoring implementation](src/model_engine.py)

| Grade | Checkout score | What the buyer sees |
| --- | --- | --- |
| A | 80 or higher | Standard COD checkout. |
| B | 50 to below 80 | A warning about future deposit requirements and a preferred delivery window prompt. |
| C | 30 to below 50 | A 20% deposit to continue with COD, or the option to switch to prepaid. |
| D | Below 30 | Standard COD is restricted. A 30% deposit or full prepayment is required. |

For example, run this in a second PowerShell window. A buyer starting at 42 points stays in Grade C for this order. The response includes `risk_tier` set to `HIGH_RISK` and `deposit_amount_thb` set to 370, or 20% of ฿1,850.

```powershell
$body = @{ buyer_reliability_score = 42; buyer_consecutive_failed_cods = 2; order_amount_thb = 1850 } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8000/api/predict/risk' -ContentType 'application/json' -Body $body
```

Delivery feedback is a separate simulation. A successful delivery adds 8 points and resets the consecutive-failure count. A return to origin (RTO) subtracts 20 points and increments the count. The endpoint returns the updated score within 0–100 and its new tier. Each request supplies its own starting state. [Feedback and EasySell rules](src/risk_policy.py)

## Data and model results

The dataset contains 50,000 synthetic orders and 12,000 buyer profiles. The generator assigns exactly 457 failures across 17,500 COD orders (2.61%) and 80 across 32,500 prepaid orders (0.25%). Among **COD orders that eventually arrive**, it sets the share delivered on the first attempt to about 88% with a preferred window and 71% without one. These rates are inputs to the case design. [Orders](data/shopee_cod_orders_example.csv) · [Buyer profiles](data/buyer_profiles.csv) · [Data generator](src/data_generator.py) · [EDA results](data/eda_summary.json)

The model uses only COD orders, with a stratified 80/20 split by order and three-fold sigmoid calibration on the training set. The saved holdout contains 3,500 orders, including 91 failures. Because the split is by order, a buyer can appear in both sets. [Training code](src/model_engine.py) · [Saved evaluation](models/model_metrics.json)

| Holdout metric | Value |
| --- | ---: |
| ROC-AUC | 0.8400 |
| Average precision | 0.3056 |
| Brier score | 0.02112 |

At the evaluation threshold of 0.15, the model caught 50 of the 91 failures and raised 126 false alarms. Checkout uses the score bands above. The simulator has a static ROC-AUC label of 0.8629. The table here and `/api/model/summary` report the evaluation saved with the model.

The savings scenario assumes 15 million monthly orders, 35% COD share, a 2.61% COD failure rate, and ฿45 per return. That puts estimated return costs at ฿6.17 million per month. Achieving the assumed **58% reduction** in returns would save about ฿3.58 million per month. [Financial calculation](src/eda_analysis.py)

## API reference

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Check service status and the `ml_model_loaded` flag. |
| GET | `/api/eda/metrics` | Read the saved dataset summary and savings scenario. |
| GET | `/api/model/summary` | Read saved holdout metrics, confusion matrix, and feature rankings. |
| POST | `/api/predict/risk` | Score a COD order and return its failure probability, tier, and deposit amount. |
| POST | `/api/orders/simulate-feedback` | Apply a delivery outcome to the supplied score and failure count. |
| POST | `/api/orders/easysell-check` | Flag orders using rules for address changes, phone verification, order value, and buyer score. |
| GET | `/api/dataset/sample` | Return a seeded sample. Use `limit` for size and `payment_method` for `COD` or `PREPAID`. |
| GET | `/api/dataset/download` | Download the synthetic orders CSV. |

## Rebuild the data and model

The [FastAPI app](main.py) serves the [HTML, CSS, and JavaScript frontend](static/) and loads the [saved model](models/cod_risk_model.joblib) at startup. To regenerate the CSVs, EDA summary, model, and evaluation, run the following commands from the repository root. These scripts replace the corresponding files in `data/` and `models/`.

```powershell
.\.venv\Scripts\python.exe src/data_generator.py
.\.venv\Scripts\python.exe src/eda_analysis.py
.\.venv\Scripts\python.exe src/model_engine.py
```

The [Render blueprint](render.yaml) runs the same three scripts during its build and starts FastAPI with Uvicorn on the port supplied by Render.

# Shopee Smart COD & Adaptive Checkout

An independent team prototype for the Shopee Ultimate Case Challenge (SUCC) 2026. The project is unaffiliated with Shopee. All orders, payments and delivery events are simulated.

A calibrated Random Forest estimates the risk of a failed cash-on-delivery (COD) order. FastAPI combines that estimate with the buyer’s history to offer standard COD, suggest a delivery window, or require a deposit or prepayment. The simulator shows how a delivery or return changes the buyer’s next checkout.

On **3,500 held-out synthetic COD orders**, the model scored **0.840 ROC-AUC** and **0.306 average precision**. A 15% cutoff flagged **50 of 91 failures** and raised **126 false alarms**. [Evaluation and limitations](#data-and-model-results) · [Saved metrics](models/model_metrics.json) · [Reproduction tests](tests/test_succ.py)

## Run locally

Use PowerShell from the repository root. The deployment configuration uses Python 3.11.9. For Python 3.13, substitute `py -3.13` in the first command. The repository includes the datasets and trained model. The requirements pin scikit-learn to the version used to save the model.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --port 8000
```

Open the [simulator](http://127.0.0.1:8000/#simulator) and try **Grade C**. For a ฿2,600 order, the demo asks for ฿520 upfront and ฿2,080 at the door. Choose COD to simulate delivery feedback or prepay in full to see the balance drop to zero. The [dataset explorer](http://127.0.0.1:8000/#dataset) filters orders by payment method and provides the CSV. The [API docs](http://127.0.0.1:8000/docs) show request and response formats.

![Grade C checkout showing a starting score of 40, an adjusted score of 37 and a 20% deposit](docs/checkout.png)

## Verify the results

The tests reconstruct the seeded test split, run the saved model, and compare its predictions with the reported metrics and confusion matrix. They also check the checkout boundaries, delivery feedback, dataset filters and API validation.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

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

Delivery feedback updates the buyer’s starting score. A successful delivery adds 8 points and resets the consecutive-failure count. A return to origin (RTO) subtracts 20 points and increments the count. The endpoint limits the score to 0–100 and reports the actual change in `score_delta`. The next checkout applies its own model adjustment. Each request supplies its own state. [Feedback and EasySell rules](src/risk_policy.py)

## Data and model results

The dataset contains 50,000 synthetic orders and 12,000 buyer profiles. The generator assigns exactly 457 failures across 17,500 COD orders (2.61%) and 80 across 32,500 prepaid orders (0.25%). Among **COD orders that eventually arrive**, it sets the share delivered on the first attempt to about 88% with a preferred window and 71% without one. These rates are inputs to the case design. [Orders](data/shopee_cod_orders_example.csv) · [Buyer profiles](data/buyer_profiles.csv) · [Data generator](src/data_generator.py) · [EDA results](data/eda_summary.json)

The model uses only COD orders, with a stratified 80/20 split by order (seed 42) and three-fold sigmoid calibration on the training set. Of the 3,500 test orders, **2,395 come from buyers also present in training**. The generator uses buyer profiles to assign failures. These results describe this simulation and cannot establish performance on unseen buyers or real shipments. [Training code](src/model_engine.py) · [Saved evaluation](models/model_metrics.json)

| Holdout metric | Value |
| --- | ---: |
| ROC-AUC | 0.8400 |
| Average precision | 0.3056 |
| Brier score | 0.02112 |

At the evaluation threshold of 0.15, the model flagged 176 orders. Of these, 50 failed and 126 were delivered. It missed 41 failures. This corresponds to 28.4% precision and 54.9% recall. The threshold measures classification performance. Checkout decisions use the score bands above.

The simulator reads `/api/model/summary`. Its `pr_auc` field stores scikit-learn’s average precision. The feature ranking comes from a separate base forest fitted on the training set and describes overall importance. Individual risk flags come from explicit rules.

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
| GET | `/api/dataset/sample` | Return a seeded sample. Use `limit` (1–100) and optional `payment_method` (`COD` or `PREPAID`, case-insensitive). |
| GET | `/api/dataset/download` | Download the synthetic orders CSV. |

## Rebuild the data and model

The [FastAPI app](main.py) serves the [HTML, CSS, and JavaScript frontend](static/) and loads the [saved model](models/cod_risk_model.joblib) at startup. To regenerate the CSVs, EDA summary, model, and evaluation, run the following commands from the repository root. These scripts replace the corresponding files in `data/` and `models/`.

```powershell
.\.venv\Scripts\python.exe src/data_generator.py
.\.venv\Scripts\python.exe src/eda_analysis.py
.\.venv\Scripts\python.exe src/model_engine.py
```

The [Render blueprint](render.yaml) installs the runtime dependencies and serves the checked-in artifacts with Uvicorn. When updating the model, regenerate and verify the matching dataset and evaluation before deployment.

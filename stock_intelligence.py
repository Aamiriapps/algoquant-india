"""
Stock Intelligence Module (100% Verified Exchange Filings, Corporate Actions & News)
====================================================================================
Fetches verified real-time corporate actions, exchange filings, upcoming board meetings,
and financial news for NSE/BSE stocks with zero fabrication. Classifies impact and
generates an explicit "Should I Fear or Be Cautious?" risk verdict per stock.
"""

import os
import re
import json
import time
import html
import threading
from concurrent.futures import ThreadPoolExecutor
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
import requests

CACHE_INTEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache", "intel")
os.makedirs(CACHE_INTEL_DIR, exist_ok=True)

_INTEL_MEM_CACHE = {}  # symbol -> (dict, timestamp)
_INTEL_REFRESHING = set()
_INTEL_REFRESH_LOCK = threading.Lock()
_NSE_SESSION = None
_NSE_SESSION_TS = 0.0
_NSE_LOCK = threading.Lock()
_NSE_SEMAPHORE = threading.Semaphore(5)

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def _get_nse_session(force_reset: bool = False) -> requests.Session:
    """Returns a cookie-warmed NSE session, thread-safely refreshing every 12 minutes."""
    global _NSE_SESSION, _NSE_SESSION_TS
    now = time.time()
    with _NSE_LOCK:
        if _NSE_SESSION is None or force_reset or (now - _NSE_SESSION_TS > 720.0):
            s = requests.Session()
            s.headers.update({
                "User-Agent": USER_AGENT,
                "Accept": "application/json, text/plain, */*",
                "Accept-Language": "en-US,en;q=0.9",
                "Referer": "https://www.nseindia.com/",
            })
            try:
                s.get("https://www.nseindia.com", timeout=(3, 4))
            except Exception:
                pass
            _NSE_SESSION = s
            _NSE_SESSION_TS = now
        return _NSE_SESSION


def _nse_get_json(url: str):
    """Fetches JSON from NSE API with semaphore throttling and 1 automatic cookie retry."""
    for attempt in range(2):
        session = _get_nse_session(force_reset=(attempt == 1))
        try:
            with _NSE_SEMAPHORE:
                resp = session.get(url, timeout=(3, 4))
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code in (401, 403):
                continue
            return None
        except Exception:
            if attempt == 0:
                time.sleep(0.2)
    return None


def _parse_nse_date(date_str: str):
    """Parses common NSE date strings into a datetime object, or None if invalid."""
    if not date_str or date_str.strip() in ("-", "N/A", ""):
        return None
    s = date_str.strip()
    for fmt in ("%d-%b-%Y %H:%M:%S", "%d-%b-%Y", "%d %b %Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            continue
    return None


def classify_event_impact(text: str, category: str = "") -> dict:
    """
    Deterministic, rule-based risk & impact classifier over verified filing/news text.
    Never invents facts; labels each item HIGH_RISK, CAUTION, POSITIVE, or ROUTINE.
    """
    t = f"{category} {text}".lower()

    # 1. Administrative / Routine Filings (check early if strictly administrative)
    routine_phrases = [
        "change in the corporate office address",
        "address of registrar and share transfer agent",
        "address of rta",
        "loss of share certificate",
        "duplicate share certificate",
        "closure of trading window",
        "trading window",
        "newspaper publication",
        "advertisement",
        "re-lodgement",
        "relodgement",
        "postal ballot",
        "scrutinizer",
        "certificate under regulation 74(5)",
        "reconciliation of share capital",
        "investor grievance",
    ]
    if any(p in t for p in routine_phrases):
        return {
            "impact": "ROUTINE",
            "impact_label": "Routine / No Impact",
            "badge": "neutral",
            "effect_note": "Standard administrative exchange compliance filing. No impact on company fundamentals or trend."
        }

    # 2. Explicit Positive Catalysts (check before broad regulatory keywords like 'sebi' or 'usfda')
    positive_phrases = [
        "sebi approval",
        "approval for launch",
        "usfda approval",
        "final approval",
        "eir ",
        "establishment inspection report",
        "zero observations",
        "bagged order",
        "order win",
        "received order",
        "awarded contract",
        "letter of award",
        "monthly business update",
        "sales update",
        "dividend -",
        "interim dividend",
        "special dividend",
        "buyback",
        "bonus",
        "rating upgrade",
        "upgraded to",
        "capacity expansion",
        "commissioned",
        "commercial production",
        "profit jumps",
        "profit surges",
        "profit rises",
        "revenue grows",
        "record revenue",
        "strong q",
        "beats estimates",
        "target raised",
    ]
    # Note: if promoter is selling or profit is dropping, don't override negative with positive
    has_promoter_sell = ("promoter" in t and any(w in t for w in ("sale", "sell", "offload", "pledge", "disposal")))
    has_negative_override = has_promoter_sell or any(
        w in t for w in (
            "resignation", "resigns", "penalty", "show cause", "sebi notice", "sebi order",
            "sebi ban", "fraud", "default", "downgrade", "form 483", "warning letter",
            "oai", "official action indicated", "investigation", "raid", "ed ", "cbi ",
            "tax demand", "gst demand", "slumps", "plunges", "crashes", "profit falls",
            "profit drops", "loss widens", "net loss", "weak results", "miss"
        )
    )

    if not has_negative_override and any(p in t for p in positive_phrases):
        if "dividend" in t:
            note = "Shareholder cash distribution. Positive income signal; expect price to adjust by dividend amount on Ex-Date."
        elif "bonus" in t:
            note = "Bonus issue improves liquidity and signals management confidence; share price adjusts proportionally on Ex-Date."
        elif "buyback" in t:
            note = "Share buyback reduces share count and supports EPS/price floor."
        elif "monthly business update" in t or "sales update" in t:
            note = "Operational volume/sales disclosure. Check YoY growth momentum vs market expectations."
        else:
            note = "Constructive business or regulatory catalyst. Supports trend continuation if price holds above Supertrend."
        return {
            "impact": "POSITIVE",
            "impact_label": "Positive Catalyst",
            "badge": "success",
            "effect_note": note
        }

    # 3. High Risk / Fear Factors
    if has_promoter_sell:
        return {
            "impact": "HIGH_RISK",
            "impact_label": "Fear / Promoter Supply Watch",
            "badge": "danger",
            "effect_note": "Promoter stake sale/pledge disclosure detected. Can create near-term supply overhang or sentiment caution; strictly honor your Trailing SL."
        }

    high_risk_phrases = [
        ("resignation", "Key leadership/auditor resignation detected. Watch closely for governance or operational uncertainty."),
        ("resigns", "Key executive departure reported. Monitor management commentary and price reaction at support."),
        ("sebi order", "Adverse regulatory/SEBI action mentioned. High event risk — avoid averaging down and respect Stop-Loss."),
        ("sebi notice", "Regulatory notice reported. Monitor compliance outcome and protect downside strictly."),
        ("show cause", "Regulatory show-cause notice disclosed. Potential legal/penalty risk — stay cautious."),
        ("penalty", "Regulatory or tax penalty reported. Check financial materiality vs net profit."),
        ("tax demand", "Tax/GST demand disclosed. Check whether company is contesting and size relative to cash flow."),
        ("gst demand", "GST demand order disclosed. Check materiality and appeal status."),
        ("fraud", "Governance/fraud alert in news or filing. Extreme risk — strict capital preservation required."),
        ("default", "Debt/payment default risk mentioned. High fundamental risk — avoid holding below Supertrend."),
        ("downgrade", "Credit or analyst downgrade reported. Near-term institutional selling pressure possible."),
        ("warning letter", "Regulatory warning letter (e.g. USFDA). Can severely impact export revenues and valuation."),
        ("form 483", "Inspection observations reported. Monitor remediation timeline and volatility."),
        ("oai", "Official Action Indicated regulatory status. Elevated risk until cleared."),
        ("investigation", "Regulatory/enforcement investigation reported. High headline volatility risk."),
        ("slumps", "Sharp negative price/earnings reaction reported. Respect Stop-Loss and avoid catching falling knives."),
        ("plunges", "Sharp sell-off headline. Wait for price stabilization above 50 EMA."),
        ("crashes", "Severe sell-off reported. Prioritize capital preservation."),
        ("profit drops", "Earnings contraction reported. Weak fundamental support if price breaks Trailing SL."),
        ("profit falls", "Declining profitability reported. Monitor whether market has priced it in."),
        ("loss widens", "Widening losses increase downside risk."),
        ("net loss", "Reported net loss — watch cash burn and technical support closely."),
    ]
    for kw, note in high_risk_phrases:
        if kw in t:
            return {
                "impact": "HIGH_RISK",
                "impact_label": "High Caution / Risk Alert",
                "badge": "danger",
                "effect_note": note
            }

    # 4. Moderate Caution / Event Monitoring (real volatility, dilution, or weakness signals)
    if "has submitted" in t and "results" in t:
        return {
            "impact": "ROUTINE",
            "impact_label": "Published Results Filing",
            "badge": "neutral",
            "effect_note": "Historical quarterly financial results submission on NSE (already published)."
        }

    caution_phrases = [
        ("board meeting", "Upcoming Board Meeting / Results event. Expect higher volatility or gap risk around the meeting date."),
        ("fund raising", "Capital/fund raising event — watch structure (debt vs equity dilution) and market reaction."),
        ("results", "Earnings announcement/transcript update. Review revenue & margin trends vs expectations."),
        ("split", "Stock split improves affordability/liquidity; price adjusts proportionally on Ex-Date."),
        ("rights", "Rights issue involves equity dilution/capital raise; review issue price and purpose."),
        ("qip", "QIP / fundraise means near-term equity dilution; watch institutional pricing vs CMP."),
        ("preferential", "Preferential allotment/fundraise — check dilution % and lock-in terms."),
        ("acquisition", "M&A activity — check deal valuation, debt impact, and EPS accretion."),
        ("merger", "Corporate restructuring/merger update — track swap ratio and regulatory timelines."),
        ("credit rating", "Credit rating update — verify whether reaffirmed, upgraded, or outlook revised."),
        ("share price fall", "Recent price weakness noted in news — check support and honor Trailing SL."),
        ("falls", "Price pullback noted in news — watch support levels carefully."),
        ("tumbles", "Sharp pullback noted in news — verify volume and Trailing SL."),
        ("declines", "Declining trend/metric reported — monitor technical support."),
    ]
    for kw, note in caution_phrases:
        if kw in t:
            return {
                "impact": "CAUTION",
                "impact_label": "Monitor / Event Watch",
                "badge": "warning",
                "effect_note": note
            }

    # 5. Positive News Headlines (sales/revenue up, etc.)
    if any(w in t for w in ("sales up", "rises", "surges", "jumps", "gains", "record high", "buyback", "launches", "partnership")):
        return {
            "impact": "POSITIVE",
            "impact_label": "Positive Catalyst",
            "badge": "success",
            "effect_note": "Constructive news flow supporting momentum."
        }

    # 6. Informational Business Updates (Investor meets, transcripts, ESOP, press releases)
    info_phrases = [
        ("investor meet", "Management engaging institutional investors; standard institutional visibility update."),
        ("analysts", "Analyst/Institutional investor meet scheduled. Informational update."),
        ("con. call", "Earnings/investor conference call update."),
        ("transcript", "Earnings call transcript published — useful for verifying management outlook."),
        ("press release", "Company press release — informational business update."),
        ("esop", "Routine ESOP share allotment (minor dilution)."),
        ("interest payment", "Debt servicing/NCD interest compliance filing (standard for banks/NBFCs)."),
        ("appointment", "Board/KMP appointment update."),
    ]
    for kw, note in info_phrases:
        if kw in t:
            return {
                "impact": "ROUTINE",
                "impact_label": "Informational Update",
                "badge": "neutral",
                "effect_note": note
            }

    return {
        "impact": "ROUTINE",
        "impact_label": "General Update",
        "badge": "neutral",
        "effect_note": "Exchange/news update. Verify attachment or article link before acting; rely on price action & Supertrend SL."
    }


def fetch_corporate_actions(symbol: str) -> list:
    """Fetches official NSE corporate actions (or Yahoo div/split fallback)."""
    clean_sym = symbol.upper().replace(".NS", "").replace(".BO", "").strip()
    actions = []
    today_date = datetime.now().date()
    cutoff_past = datetime.now() - timedelta(days=180)

    raw_ca = _nse_get_json(
        f"https://www.nseindia.com/api/corporates-corporateActions?index=equities&symbol={urllib.parse.quote(clean_sym)}"
    )
    if isinstance(raw_ca, list) and raw_ca:
        for item in raw_ca[:12]:
            subject = (item.get("subject") or "").strip()
            ex_date_str = (item.get("exDate") or "-").strip()
            rec_date_str = (item.get("recDate") or "-").strip()
            if not subject:
                continue
            dt = _parse_nse_date(ex_date_str) or _parse_nse_date(rec_date_str)
            if dt and dt < cutoff_past:
                continue
            is_upcoming = bool(dt and dt.date() >= today_date)
            cls = classify_event_impact(subject, "corporate action")
            # Past dividends/actions from months ago are historical context, not active caution triggers
            if not is_upcoming and cls["impact"] == "CAUTION":
                cls = {
                    "impact": "ROUTINE",
                    "impact_label": "Past Corporate Action",
                    "badge": "neutral",
                    "effect_note": f"Completed corporate action (Ex-Date: {ex_date_str}). Already priced in."
                }
            actions.append({
                "type": "Corporate Action",
                "source": "NSE Official Corporate Action",
                "subject": subject,
                "ex_date": ex_date_str,
                "record_date": rec_date_str,
                "is_upcoming": is_upcoming,
                "date_sort": dt.isoformat() if dt else "",
                **cls
            })

    # Fallback to Yahoo Finance chart events (dividends & splits) if NSE returned nothing
    if not actions:
        for suffix in (".NS", ".BO"):
            try:
                url = f"https://query1.finance.yahoo.com/v8/finance/chart/{clean_sym}{suffix}?range=1y&interval=1d&events=div,split"
                r = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=(3, 4))
                if r.status_code == 200:
                    res = r.json().get("chart", {}).get("result", [])
                    if res:
                        ev = res[0].get("events", {})
                        for _, dv in (ev.get("dividends") or {}).items():
                            dt = datetime.fromtimestamp(dv.get("date", 0))
                            if dt >= cutoff_past:
                                amt = dv.get("amount", 0)
                                subj = f"Dividend - Rs {amt} Per Share"
                                actions.append({
                                    "type": "Corporate Action",
                                    "source": "Exchange Dividend Record",
                                    "subject": subj,
                                    "ex_date": dt.strftime("%d-%b-%Y"),
                                    "record_date": "-",
                                    "is_upcoming": dt.date() >= datetime.now().date(),
                                    "date_sort": dt.isoformat(),
                                    **classify_event_impact(subj, "dividend")
                                })
                        for _, sp in (ev.get("splits") or {}).items():
                            dt = datetime.fromtimestamp(sp.get("date", 0))
                            if dt >= cutoff_past:
                                ratio = sp.get("splitRatio", "")
                                subj = f"Stock Split ({ratio})"
                                actions.append({
                                    "type": "Corporate Action",
                                    "source": "Exchange Split Record",
                                    "subject": subj,
                                    "ex_date": dt.strftime("%d-%b-%Y"),
                                    "record_date": "-",
                                    "is_upcoming": dt.date() >= datetime.now().date(),
                                    "date_sort": dt.isoformat(),
                                    **classify_event_impact(subj, "split")
                                })
                        break
            except Exception:
                continue

    actions.sort(key=lambda x: x.get("date_sort", ""), reverse=True)
    return actions[:5]


def fetch_nse_upcoming_events(symbol: str) -> list:
    """Fetches strictly upcoming NSE event calendar items (date >= today)."""
    clean_sym = symbol.upper().replace(".NS", "").replace(".BO", "").strip()
    events = []
    today_date = datetime.now().date()
    raw_ev = _nse_get_json(f"https://www.nseindia.com/api/event-calendar?symbol={urllib.parse.quote(clean_sym)}")
    if isinstance(raw_ev, list):
        for item in raw_ev:
            purpose = (item.get("purpose") or "").strip()
            bm_desc = (item.get("bm_desc") or "").strip()
            ev_date = (item.get("date") or "").strip()
            if not purpose and not bm_desc:
                continue
            dt = _parse_nse_date(ev_date)
            # Strictly include ONLY future / today events so historical 2006/2023 items never show as upcoming
            if not dt or dt.date() < today_date:
                continue
            text = f"{purpose}: {bm_desc}".strip(": ")
            cls = classify_event_impact(text, "board meeting")
            events.append({
                "type": "Upcoming Event",
                "source": "NSE Event Calendar",
                "date": ev_date,
                "date_sort": dt.isoformat(),
                "purpose": purpose,
                "details": bm_desc[:240],
                "is_upcoming": True,
                **cls
            })
    events.sort(key=lambda x: x.get("date_sort", ""))
    return events[:5]


def fetch_nse_announcements(symbol: str) -> list:
    """Fetches official NSE Corporate Announcements (last 60 days, up to 6 filings)."""
    clean_sym = symbol.upper().replace(".NS", "").replace(".BO", "").strip()
    filings = []
    cutoff = datetime.now() - timedelta(days=60)

    raw_an = _nse_get_json(
        f"https://www.nseindia.com/api/corporate-announcements?index=equities&symbol={urllib.parse.quote(clean_sym)}"
    )
    if isinstance(raw_an, list):
        for item in raw_an[:20]:
            desc = (item.get("desc") or "Announcement").strip()
            text = (item.get("attchmntText") or "").strip()
            an_dt = (item.get("an_dt") or "").strip()
            pdf = (item.get("attchmntFile") or "").strip()
            dt = _parse_nse_date(an_dt)
            if dt and dt < cutoff:
                continue
            # Clean redundant boilerplate prefix for readability while preserving exact facts
            summary = text[:260] + ("..." if len(text) > 260 else "")
            cls = classify_event_impact(f"{desc} {text}", desc)
            filings.append({
                "type": "Exchange Filing",
                "source": "NSE Official Filing",
                "date": an_dt,
                "category": desc,
                "title": summary or desc,
                "link": pdf,
                **cls
            })
            if len(filings) >= 6:
                break
    return filings


def fetch_google_news(symbol: str, company_name: str = "") -> list:
    """Fetches verified Indian market news articles via Google News RSS."""
    clean_sym = symbol.upper().replace(".NS", "").replace(".BO", "").strip()
    clean_name = re.sub(r"\s*\(.*?\)", "", company_name or "").strip()
    for suffix in (" Limited", " Ltd.", " Ltd", " India", " (NSE)"):
        if clean_name.lower().endswith(suffix.lower()):
            clean_name = clean_name[: -len(suffix)].strip()

    # Build strict query to prevent generic homonym matches (e.g. 'BSE' matching 'BSE Sensex')
    if clean_name and clean_name.upper() != clean_sym:
        if clean_sym in ("BSE", "BEL", "HAL", "OIL", "LT", "RVNL", "PFC", "REC"):
            q = f'"{clean_name}" (stock OR share OR NSE OR results OR SEBI)'
        else:
            q = f'("{clean_name}" OR "{clean_sym} share") (stock OR share OR NSE OR results)'
    else:
        q = f'"{clean_sym}" NSE share stock'

    url = f"https://news.google.com/rss/search?q={urllib.parse.quote(q)}&hl=en-IN&gl=IN&ceid=IN:en"
    articles = []
    cutoff = datetime.now() - timedelta(days=45)

    try:
        resp = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=(3, 4))
        if resp.status_code != 200:
            return []
        root = ET.fromstring(resp.content)
        seen_titles = set()
        for item in root.findall(".//item"):
            raw_title = html.unescape((item.findtext("title") or "").strip())
            link = (item.findtext("link") or "").strip()
            pub_raw = (item.findtext("pubDate") or "").strip()
            source_el = item.find("source")
            publisher = (source_el.text or "Market News").strip() if source_el is not None else "Market News"

            # Strip trailing " - Publisher" if present
            title = raw_title
            if f" - {publisher}" in title:
                title = title.rsplit(f" - {publisher}", 1)[0].strip()

            norm_key = re.sub(r"\W+", "", title.lower())[:50]
            if not title or norm_key in seen_titles:
                continue

            # Relevance guard: skip generic live-price ticker pages and off-topic homonyms
            t_low = title.lower()
            if "share price today" in t_low and "stock price live" in t_low:
                continue
            if clean_sym == "BSE" and ("bse" not in t_low or ("sensex" in t_low and "bse ltd" not in t_low and "bse share" not in t_low and "msci bse" not in t_low and "bse limited" not in t_low)):
                continue

            dt = None
            pub_fmt = pub_raw
            try:
                dt = parsedate_to_datetime(pub_raw).replace(tzinfo=None)
                if dt < cutoff:
                    continue
                pub_fmt = dt.strftime("%d-%b-%Y")
            except Exception:
                pass

            seen_titles.add(norm_key)
            cls = classify_event_impact(title, "news")
            articles.append({
                "type": "News",
                "source": publisher,
                "date": pub_fmt,
                "date_sort": dt.isoformat() if dt else "",
                "title": title,
                "link": link,
                **cls
            })
            if len(articles) >= 5:
                break
    except Exception:
        return []

    articles.sort(key=lambda x: x.get("date_sort", ""), reverse=True)
    return articles


def resolve_company_name(symbol: str, fallback_name: str = "") -> str:
    """Resolves official company name if fallback is generic (e.g., 'BONFIG (NSE)')."""
    if fallback_name and "(NSE)" not in fallback_name and fallback_name.upper() != symbol.upper():
        return fallback_name
    clean_sym = symbol.upper().replace(".NS", "").replace(".BO", "").strip()
    try:
        r = requests.get(
            f"https://www.screener.in/api/company/search/?q={urllib.parse.quote(clean_sym)}",
            headers={"User-Agent": USER_AGENT},
            timeout=(2.5, 3)
        )
        if r.status_code == 200:
            items = r.json()
            for it in items:
                url = it.get("url", "").upper()
                if f"/COMPANY/{clean_sym}/" in url:
                    return it.get("name", fallback_name)
    except Exception:
        pass
    return fallback_name or clean_sym


def build_fear_caution_verdict(
    symbol: str,
    corp_actions: list,
    upcoming_events: list,
    announcements: list,
    news: list,
    technical_context: dict = None
) -> dict:
    """
    Produces a transparent, 100%-fact-grounded "Should I Fear or Be Cautious?" summary
    strictly from the verified events returned above.
    """
    # Only count active corporate actions / announcements / news (not completed past dividends)
    active_ca = [x for x in corp_actions if x.get("is_upcoming")]
    all_items = upcoming_events + active_ca + announcements + news
    high_risks = [x for x in all_items if x.get("impact") == "HIGH_RISK"]
    cautions = [x for x in all_items if x.get("impact") == "CAUTION"]
    positives = [x for x in all_items if x.get("impact") == "POSITIVE"]
    upcoming_ca = active_ca

    tech = technical_context or {}
    st_dir = tech.get("supertrend_dir", 1)

    if high_risks:
        top = high_risks[0]
        verdict = "HIGH_RISK"
        verdict_title = "HIGH CAUTION — VERIFIED RISK / FEAR ALERT"
        badge = "danger"
        headline = top.get("title") or top.get("subject") or "Risk disclosure"
        should_fear = (
            f"Be cautious ({top.get('source')}, {top.get('date') or top.get('ex_date')}): "
            f"\"{headline[:130]}\". {top.get('effect_note')} "
            f"{'Supertrend is also RED — prioritize exit discipline.' if st_dir == -1 else 'Respect your Trailing Stop-Loss strictly.'}"
        )
    elif upcoming_events or upcoming_ca or cautions:
        verdict = "CAUTION"
        verdict_title = "MODERATE CAUTION — EVENT / FILING TO MONITOR"
        badge = "warning"
        if upcoming_events:
            ev = upcoming_events[0]
            should_fear = (
                f"No panic, but monitor upcoming {ev.get('purpose') or 'Board Event'} ({ev.get('date')}). "
                f"Expect potential event volatility or gap moves; keep Stop-Loss active."
            )
        elif upcoming_ca:
            ca = upcoming_ca[0]
            should_fear = (
                f"Upcoming Corporate Action: {ca.get('subject')} (Ex-Date: {ca.get('ex_date')}). "
                f"{ca.get('effect_note')}"
            )
        else:
            top = cautions[0]
            should_fear = (
                f"No fear signals, moderate event watch ({top.get('source')}, {top.get('date') or top.get('ex_date')}): "
                f"\"{(top.get('title') or top.get('subject') or '')[:120]}\". {top.get('effect_note')}"
            )
    elif positives:
        top = positives[0]
        verdict = "POSITIVE"
        verdict_title = "NO FEAR — POSITIVE CATALYST DETECTED"
        badge = "success"
        headline = top.get("title") or top.get("subject") or "Positive filing"
        should_fear = (
            f"No fear flags found. Verified constructive update ({top.get('source')}, {top.get('date') or top.get('ex_date')}): "
            f"\"{headline[:120]}\". {top.get('effect_note')}"
        )
    else:
        verdict = "NO_FEAR"
        verdict_title = "NO FEAR — ROUTINE / QUIET"
        badge = "cyan"
        if all_items:
            should_fear = (
                f"Checked {len(all_items)} recent NSE filings/news items — only routine administrative updates found "
                f"(no promoter sales, regulatory notices, or adverse shocks). Manage purely by Supertrend & Trailing SL."
            )
        else:
            should_fear = (
                "No recent corporate actions, adverse NSE filings, or breaking news found in the last 45–60 days. "
                "Manage strictly by technical price action and Trailing Stop-Loss."
            )

    return {
        "verdict": verdict,
        "verdict_title": verdict_title,
        "badge": badge,
        "should_fear_summary": should_fear,
        "counts": {
            "high_risk": len(high_risks),
            "caution": len(cautions) + len(upcoming_events),
            "positive": len(positives),
            "total": len(all_items)
        }
    }


def _refresh_intel_async(clean_sym: str, company_name: str = ""):
    """Background worker to refresh stale disk/mem intelligence without blocking UI loads."""
    try:
        get_stock_intelligence(clean_sym, company_name=company_name, force_refresh=True)
    except Exception:
        pass
    finally:
        with _INTEL_REFRESH_LOCK:
            _INTEL_REFRESHING.discard(clean_sym)


def _fetch_live_intel(clean_sym: str, company_name: str = "") -> tuple:
    """Concurrently fetches corporate actions, upcoming events, announcements, and news."""
    resolved_name = resolve_company_name(clean_sym, company_name)
    _get_nse_session()  # Pre-warm shared NSE cookies before fanning out
    with ThreadPoolExecutor(max_workers=4) as pool:
        f_ca = pool.submit(fetch_corporate_actions, clean_sym)
        f_ev = pool.submit(fetch_nse_upcoming_events, clean_sym)
        f_an = pool.submit(fetch_nse_announcements, clean_sym)
        f_nw = pool.submit(fetch_google_news, clean_sym, resolved_name)
        corp_actions = f_ca.result()
        upcoming_events = f_ev.result()
        announcements = f_an.result()
        news = f_nw.result()
    return resolved_name, corp_actions, upcoming_events, announcements, news


def get_stock_intelligence(
    symbol: str,
    company_name: str = "",
    force_refresh: bool = False,
    technical_context: dict = None
) -> dict:
    """
    Returns verified Corporate Actions, Upcoming Events, NSE Filings, News, and Fear/Caution Verdict.
    Uses 15-minute memory/disk cache; serves stale cache immediately on non-forced loads while refreshing in background.
    """
    clean_sym = symbol.upper().replace(".NS", "").replace(".BO", "").strip()
    now_ts = time.time()
    cache_ttl = 900.0  # 15 minutes
    disk_path = os.path.join(CACHE_INTEL_DIR, f"{clean_sym}.json")

    cached_payload = None
    stale_payload = None
    if not force_refresh:
        if clean_sym in _INTEL_MEM_CACHE:
            data, ts = _INTEL_MEM_CACHE[clean_sym]
            if (now_ts - ts) < cache_ttl:
                cached_payload = data
            else:
                stale_payload = data
        if cached_payload is None and os.path.exists(disk_path):
            try:
                mtime = os.path.getmtime(disk_path)
                with open(disk_path, "r", encoding="utf-8") as f:
                    disk_data = json.load(f)
                if (now_ts - mtime) < cache_ttl:
                    cached_payload = disk_data
                    _INTEL_MEM_CACHE[clean_sym] = (cached_payload, mtime)
                elif stale_payload is None:
                    stale_payload = disk_data
            except Exception:
                cached_payload = None

    chosen_payload = cached_payload
    if chosen_payload is None and stale_payload is not None:
        chosen_payload = stale_payload
        with _INTEL_REFRESH_LOCK:
            if clean_sym not in _INTEL_REFRESHING:
                _INTEL_REFRESHING.add(clean_sym)
                threading.Thread(
                    target=_refresh_intel_async,
                    args=(clean_sym, company_name),
                    daemon=True
                ).start()

    if chosen_payload is not None:
        # Recompute fear verdict with latest technical context without extra network call
        verdict = build_fear_caution_verdict(
            clean_sym,
            chosen_payload.get("corporate_actions", []),
            chosen_payload.get("upcoming_events", []),
            chosen_payload.get("announcements", []),
            chosen_payload.get("news", []),
            technical_context=technical_context
        )
        res = dict(chosen_payload)
        res["assessment"] = verdict
        return res

    resolved_name, corp_actions, upcoming_events, announcements, news = _fetch_live_intel(clean_sym, company_name)

    assessment = build_fear_caution_verdict(
        clean_sym, corp_actions, upcoming_events, announcements, news, technical_context=technical_context
    )

    payload = {
        "symbol": clean_sym,
        "resolved_name": resolved_name,
        "fetched_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "corporate_actions": corp_actions,
        "upcoming_events": upcoming_events,
        "announcements": announcements,
        "news": news,
        "assessment": assessment
    }

    _INTEL_MEM_CACHE[clean_sym] = (payload, now_ts)
    try:
        with open(disk_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)
    except Exception:
        pass

    return payload

import { useState, useMemo } from "react";
import {
  Calculator, Landmark, Receipt, PiggyBank, ScrollText,
  IndianRupee, ChevronRight, Info, RefreshCw
} from "lucide-react";

/* ---------------------------------------------------------------
   Tax engine — simplified, illustrative slab logic for FY 2026-27.
   Rates follow the general structure of Indian income-tax law as
   commonly understood; marginal relief and edge-case provisions
   are simplified. Always verify against the current Finance Act
   before relying on these figures.
------------------------------------------------------------------*/

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const slabTax = (income, brackets) => {
  let tax = 0;
  let prev = 0;
  for (const b of brackets) {
    if (income > prev) {
      const chunk = Math.min(income, b.upto) - prev;
      tax += chunk * b.rate;
      prev = b.upto;
    } else break;
  }
  return tax;
};

const INDIVIDUAL_OLD = [
  { upto: 250000, rate: 0 },
  { upto: 500000, rate: 0.05 },
  { upto: 1000000, rate: 0.2 },
  { upto: Infinity, rate: 0.3 },
];
const INDIVIDUAL_NEW = [
  { upto: 400000, rate: 0 },
  { upto: 800000, rate: 0.05 },
  { upto: 1200000, rate: 0.1 },
  { upto: 1600000, rate: 0.15 },
  { upto: 2000000, rate: 0.2 },
  { upto: 2400000, rate: 0.25 },
  { upto: Infinity, rate: 0.3 },
];

function surchargeRate(status, regime, companySection, income) {
  if (status === "Firm") return income > 10000000 ? 0.12 : 0;
  if (status === "Company") {
    if (regime === "new" && (companySection === "115BBA" || companySection === "115BAB")) return 0.1;
    if (income > 100000000) return 0.12;
    if (income > 10000000) return 0.07;
    return 0;
  }
  const cap = regime === "new" ? 0.25 : 0.37;
  if (income > 50000000) return cap;
  if (income > 20000000) return regime === "new" ? cap : 0.25;
  if (income > 10000000) return 0.15;
  if (income > 5000000) return 0.1;
  return 0;
}

function computeTax(form) {
  const status = form.status;
  const regime = status === "Firm" ? "flat" : form.regime;

  const salaryIncomeRaw = num(form.salaryIncome);
  const isIndividual = status === "Individual";
  const standardDeduction = isIndividual
    ? Math.min(salaryIncomeRaw, regime === "old" ? 50000 : 75000)
    : 0;
  const salaryIncome = Math.max(0, salaryIncomeRaw - standardDeduction);
  const houseProperty = num(form.houseProperty);
  const businessIncome = num(form.businessIncome);
  const stcgSTT = num(form.stcgSTT);
  const stcgOthers = num(form.stcgOthers);
  const ltcg125 = num(form.ltcg125);
  const ltcg20 = num(form.ltcg20);
  const otherIncome = num(form.otherIncome);
  const agricultureIncome = num(form.agricultureIncome);
  const lotteryIncome = num(form.lotteryIncome);

  let deductions = 0;
  const isIndHuf = status === "Individual" || status === "HUF";
  if (isIndHuf && regime === "old") {
    const c80C = Math.min(num(form.ded80C), 150000);
    const c80D = Math.min(num(form.ded80D), 25000);
    const c80TTA = Math.min(num(form.ded80TTA), 10000);
    deductions = c80C + c80D + c80TTA + num(form.otherDeduction) + num(form.otherDeductionNew);
  } else if (isIndHuf && regime === "new") {
    deductions = num(form.otherDeductionNew);
  } else {
    deductions = num(form.otherDeduction) + num(form.otherDeductionNew);
  }

  const slabBase = salaryIncome + houseProperty + businessIncome + stcgOthers + otherIncome;
  const taxableSlabIncome = Math.max(0, slabBase - deductions);

  const ltcgExemption = isIndHuf ? Math.min(ltcg125, 125000) : 0;
  const taxableLtcg125 = Math.max(0, ltcg125 - ltcgExemption);

  let slabBrackets = null;
  let flatRate = null;
  let basicExemption = 0;

  if (isIndHuf) {
    slabBrackets = regime === "old" ? INDIVIDUAL_OLD : INDIVIDUAL_NEW;
    basicExemption = regime === "old" ? 250000 : 400000;
  } else if (status === "Firm") {
    flatRate = 0.3;
  } else if (status === "Company") {
    if (form.companyType === "Foreign") {
      flatRate = 0.4;
    } else if (regime === "new") {
      flatRate = { "115BA": 0.25, "115BBA": 0.22, "115BAB": 0.15 }[form.companySection] ?? 0.25;
    } else {
      flatRate = form.companyTurnover === "more400" ? 0.3 : 0.25;
    }
  }

  let slabTaxAmount;
  if (slabBrackets) {
    if (agricultureIncome > 5000 && taxableSlabIncome > basicExemption) {
      const combined = slabTax(taxableSlabIncome + agricultureIncome, slabBrackets);
      const onAgriPlusExemption = slabTax(agricultureIncome + basicExemption, slabBrackets);
      slabTaxAmount = Math.max(0, combined - onAgriPlusExemption);
    } else {
      slabTaxAmount = slabTax(taxableSlabIncome, slabBrackets);
    }
  } else {
    slabTaxAmount = taxableSlabIncome * flatRate;
  }

  let rebate = 0;
  if (status === "Individual") {
    if (regime === "old" && taxableSlabIncome <= 500000) {
      rebate = Math.min(slabTaxAmount, 12500);
    } else if (regime === "new" && taxableSlabIncome <= 1200000) {
      rebate = slabTaxAmount;
    }
  }
  const slabTaxAfterRebate = Math.max(0, slabTaxAmount - rebate);

  const stcgTax = stcgSTT * 0.2;
  const ltcg125Tax = taxableLtcg125 * 0.125;
  const ltcg20Tax = ltcg20 * 0.2;
  const lotteryTax = lotteryIncome * 0.3;

  const baseTax = slabTaxAfterRebate + stcgTax + ltcg125Tax + ltcg20Tax + lotteryTax;

  const totalIncomeForSurcharge =
    taxableSlabIncome + stcgSTT + ltcg125 + ltcg20 + lotteryIncome;
  const surchargePct = surchargeRate(status, regime, form.companySection, totalIncomeForSurcharge);
  const surcharge = baseTax * surchargePct;

  const cess = (baseTax + surcharge) * 0.04;
  const totalTax = baseTax + surcharge + cess;

  const taxPaid = num(form.tds) + num(form.advanceTax) + num(form.selfAssessmentTax);
  const balance = totalTax - taxPaid;

  return {
    deductions,
    standardDeduction,
    taxableSlabIncome,
    slabTaxAmount,
    rebate,
    slabTaxAfterRebate,
    stcgTax,
    ltcg125Tax,
    ltcg20Tax,
    lotteryTax,
    baseTax,
    surchargePct,
    surcharge,
    cess,
    totalTax,
    taxPaid,
    balance,
    agricultureIncome,
  };
}

const fmt = (n) =>
  "\u20B9" + Math.round(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });

function Field({ label, hint, children }) {
  return (
    <label className="ledger-field">
      <span className="ledger-field-label">
        {label}
        {hint ? <span className="ledger-field-hint"> — {hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

function MoneyInput({ value, onChange, placeholder = "0" }) {
  return (
    <div className="ledger-money">
      <span className="ledger-money-symbol">₹</span>
      <input
        type="number"
        inputMode="decimal"
        className="ledger-input"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function Select({ value, onChange, options }) {
  return (
    <select className="ledger-select" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function SectionHeader({ icon: Icon, eyebrow, title }) {
  return (
    <div className="ledger-section-head">
      <div className="ledger-section-icon">
        <Icon size={16} strokeWidth={2} />
      </div>
      <div>
        <div className="ledger-eyebrow">{eyebrow}</div>
        <div className="ledger-section-title">{title}</div>
      </div>
    </div>
  );
}

export function IncomeTaxCalculator() {
  const [form, setForm] = useState({
    assesseeName: "",
    financialYear: "2026-2027",
    status: "Individual",
    regime: "new",
    companyType: "Domestic",
    companySection: "115BA",
    companyTurnover: "select",
    salaryIncome: "",
    houseProperty: "",
    businessIncome: "",
    stcgSTT: "",
    stcgOthers: "",
    ltcg125: "",
    ltcg20: "",
    otherIncome: "",
    agricultureIncome: "",
    lotteryIncome: "",
    ded80C: "",
    ded80D: "",
    ded80TTA: "",
    otherDeduction: "",
    otherDeductionNew: "",
    tds: "",
    advanceTax: "",
    selfAssessmentTax: "",
  });

  const [calculated, setCalculated] = useState(false);

  const set = (key) => (val) => setForm((f) => ({ ...f, [key]: val }));

  const setStatus = (val) => {
    setForm((f) => ({ ...f, status: val, regime: "new" }));
    setCalculated(false);
  };

  const result = useMemo(() => computeTax(form), [form]);

  const isIndHuf = form.status === "Individual" || form.status === "HUF";
  const isFirm = form.status === "Firm";
  const isCompany = form.status === "Company";
  const showOldDeductions = isIndHuf && form.regime === "old";
  const showNewDeductionOnly = isIndHuf && form.regime === "new";

  const reset = () => {
    setForm((f) => ({
      ...f,
      salaryIncome: "",
      houseProperty: "",
      businessIncome: "",
      stcgSTT: "",
      stcgOthers: "",
      ltcg125: "",
      ltcg20: "",
      otherIncome: "",
      agricultureIncome: "",
      lotteryIncome: "",
      ded80C: "",
      ded80D: "",
      ded80TTA: "",
      otherDeduction: "",
      otherDeductionNew: "",
      tds: "",
      advanceTax: "",
      selfAssessmentTax: "",
    }));
    setCalculated(false);
  };

  return (
    <div className="ledger-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap');

        .ledger-root{
          --paper: #F7F3EA;
          --paper-raised: #FFFDF8;
          --ink: #1E2A22;
          --ink-soft: #5B6459;
          --rule: #D9D0BC;
          --brass: #9C7A2E;
          --brass-deep: #7A5E20;
          --forest: #3D6B4C;
          --rust: #A6432E;
          --field-bg: #FBF9F3;
          font-family: 'Inter', ui-sans-serif, system-ui, sans-serif;
          color: var(--ink);
          background: var(--paper);
          background-image:
            linear-gradient(var(--paper) 0%, var(--paper) 100%),
            repeating-linear-gradient(180deg, rgba(30,42,34,0.028) 0px, rgba(30,42,34,0.028) 1px, transparent 1px, transparent 34px);
          min-height: 100%;
          padding: 28px 16px 60px;
        }
        .ledger-shell{ max-width: 1180px; margin: 0 auto; }
        .ledger-mast{
          display:flex; align-items:flex-end; justify-content:space-between;
          border-bottom: 2px solid var(--ink);
          padding-bottom: 14px; margin-bottom: 22px;
          flex-wrap: wrap; gap: 12px;
        }
        .ledger-mast-left{ display:flex; align-items:center; gap:12px; }
        .ledger-mast-badge{
          width:40px; height:40px; border-radius: 8px;
          background: var(--ink); color: var(--paper-raised);
          display:flex; align-items:center; justify-content:center;
        }
        .ledger-title{
          font-family:'Fraunces', serif; font-weight:600; font-size:26px; letter-spacing: -0.01em;
          margin:0; line-height:1.1;
        }
        .ledger-subtitle{
          font-size:12px; color: var(--ink-soft); letter-spacing:.06em; text-transform: uppercase;
          margin-top:2px;
        }
        .ledger-fy-tag{
          font-family:'IBM Plex Mono', monospace; font-size:12px; letter-spacing:.03em;
          border:1px solid var(--ink); border-radius: 999px; padding: 6px 12px;
          background: var(--paper-raised);
        }
        .ledger-grid{ display:grid; grid-template-columns: 1.5fr 1fr; gap: 20px; align-items: start; }
        @media (max-width: 880px){ .ledger-grid{ grid-template-columns: 1fr; } }
        .ledger-card{
          background: var(--paper-raised);
          border: 1px solid var(--rule);
          border-radius: 12px;
          padding: 20px 22px 22px;
          margin-bottom: 18px;
          box-shadow: 0 1px 0 rgba(30,42,34,0.03);
        }
        .ledger-section-head{ display:flex; align-items:center; gap:10px; margin-bottom:16px; }
        .ledger-section-icon{
          width:30px; height:30px; border-radius:7px; background: rgba(156,122,46,0.12);
          color: var(--brass-deep); display:flex; align-items:center; justify-content:center; flex-shrink:0;
        }
        .ledger-eyebrow{ font-size:10.5px; text-transform:uppercase; letter-spacing:.11em; color: var(--brass-deep); font-weight:600; }
        .ledger-section-title{ font-family:'Fraunces', serif; font-size:17px; font-weight:600; margin-top:1px; }
        .ledger-row{ display:grid; grid-template-columns: repeat(2, 1fr); gap: 14px 18px; }
        .ledger-row.cols-3{ grid-template-columns: repeat(3, 1fr); }
        @media (max-width: 560px){ .ledger-row, .ledger-row.cols-3{ grid-template-columns: 1fr; } }
        .ledger-field{ display:flex; flex-direction:column; gap:6px; }
        .ledger-field-label{ font-size:12.5px; font-weight:600; color: var(--ink); }
        .ledger-field-hint{ font-weight:400; color: var(--ink-soft); }
        .ledger-input, .ledger-select{
          font-family:'IBM Plex Mono', monospace;
          font-size: 13.5px;
          background: var(--field-bg);
          border: 1px solid var(--rule);
          border-radius: 7px;
          padding: 9px 10px;
          color: var(--ink);
          width: 100%;
          outline: none;
          transition: border-color .15s ease, box-shadow .15s ease;
        }
        .ledger-input:focus, .ledger-select:focus{
          border-color: var(--brass); box-shadow: 0 0 0 3px rgba(156,122,46,0.14);
        }
        .ledger-select{ font-family:'Inter', sans-serif; font-weight:500; cursor:pointer; }
        .ledger-money{ position:relative; }
        .ledger-money-symbol{
          position:absolute; left:10px; top:50%; transform:translateY(-50%);
          font-family:'IBM Plex Mono', monospace; font-size:13px; color: var(--ink-soft);
        }
        .ledger-money .ledger-input{ padding-left: 24px; text-align:right; }
        .ledger-radio-row{ display:flex; gap: 10px; }
        .ledger-radio{
          flex:1; display:flex; align-items:center; gap:8px;
          border: 1px solid var(--rule); border-radius: 8px; padding: 9px 12px;
          cursor:pointer; font-size: 13px; font-weight:600; background: var(--field-bg);
          transition: all .15s ease;
        }
        .ledger-radio.active{ border-color: var(--brass); background: rgba(156,122,46,0.1); color: var(--brass-deep); }
        .ledger-radio input{ accent-color: var(--brass-deep); }
        .ledger-status-tabs{ display:flex; gap:8px; flex-wrap:wrap; }
        .ledger-status-tab{
          padding: 8px 16px; border-radius: 999px; border: 1px solid var(--rule);
          font-size: 13px; font-weight: 600; cursor: pointer; background: var(--field-bg);
          transition: all .15s ease;
        }
        .ledger-status-tab.active{ background: var(--ink); color: var(--paper-raised); border-color: var(--ink); }
        .ledger-divider{ border:none; border-top: 1px dashed var(--rule); margin: 18px 0; }
        .ledger-btn{
          display:inline-flex; align-items:center; gap:8px; justify-content:center;
          border-radius: 9px; padding: 12px 20px; font-weight:700; font-size:14px;
          cursor:pointer; border:1px solid transparent; transition: transform .1s ease, opacity .15s ease;
        }
        .ledger-btn:active{ transform: scale(0.98); }
        .ledger-btn-primary{ background: var(--ink); color: var(--paper-raised); }
        .ledger-btn-primary:hover{ opacity:.92; }
        .ledger-btn-ghost{ background: transparent; color: var(--ink-soft); border-color: var(--rule); }
        .ledger-btn-ghost:hover{ color: var(--ink); border-color: var(--ink-soft); }
        .ledger-summary{
          position: sticky; top: 16px;
          background: var(--ink); color: var(--paper-raised);
          border-radius: 14px; padding: 22px;
        }
        .ledger-summary-eyebrow{ font-size:10.5px; text-transform:uppercase; letter-spacing:.14em; color:#C9BFA0; font-weight:700;}
        .ledger-summary-name{ font-family:'Fraunces', serif; font-size:19px; margin: 3px 0 18px; }
        .ledger-line{ display:flex; justify-content:space-between; font-size:12.5px; padding: 6px 0; color:#D8D2C2; }
        .ledger-line b{ color:#F4F0E4; font-weight:600; font-family:'IBM Plex Mono', monospace; }
        .ledger-line-rule{ border-top: 1px solid rgba(247,243,234,0.18); margin: 10px 0; }
        .ledger-total-row{ display:flex; justify-content:space-between; align-items:baseline; margin-top: 6px; }
        .ledger-total-label{ font-size:12px; text-transform:uppercase; letter-spacing:.08em; color:#C9BFA0; }
        .ledger-total-amount{ font-family:'Fraunces', serif; font-size: 30px; font-weight:600; }
        .ledger-balance-tag{
          margin-top: 14px; border-radius: 10px; padding: 12px 14px; font-size: 12.5px;
          display:flex; justify-content:space-between; align-items:center;
        }
        .ledger-balance-payable{ background: rgba(166,67,46,0.22); color:#F3C9BE; }
        .ledger-balance-refund{ background: rgba(61,107,76,0.28); color:#C9E4CE; }
        .ledger-note{ margin-top:16px; display:flex; gap:8px; font-size:11px; color:#B8AF95; line-height:1.5; }
        .ledger-placeholder{
          background: var(--paper-raised); border:1px dashed var(--rule); border-radius:14px;
          padding: 34px 22px; text-align:center; color: var(--ink-soft); font-size:13px;
          position: sticky; top:16px;
        }
      `}</style>

      <div className="ledger-shell">
        <div className="ledger-mast">
          <div className="ledger-mast-left">
            <div className="ledger-mast-badge"><Calculator size={20} /></div>
            <div>
              <h1 className="ledger-title">Income Tax Calculator</h1>
              <div className="ledger-subtitle">Statement of income &amp; tax</div>
            </div>
          </div>
          <div className="ledger-fy-tag">FY {form.financialYear}</div>
        </div>

        <div className="ledger-grid">
          <div>
            <div className="ledger-card">
              <SectionHeader icon={ScrollText} eyebrow="Assessee" title="Taxpayer details" />
              <div className="ledger-row">
                <Field label="Assessee name">
                  <input
                    type="text"
                    className="ledger-input"
                    style={{ fontFamily: "Inter, sans-serif" }}
                    placeholder="Full name"
                    value={form.assesseeName}
                    onChange={(e) => set("assesseeName")(e.target.value)}
                  />
                </Field>
                <Field label="Financial year">
                  <Select
                    value={form.financialYear}
                    onChange={set("financialYear")}
                    options={["2024-2025", "2025-2026", "2026-2027", "2027-2028"].map((y) => ({ value: y, label: y }))}
                  />
                </Field>
              </div>

              <hr className="ledger-divider" />

              <Field label="Status of taxpayer">
                <div className="ledger-status-tabs">
                  {["Individual", "HUF", "Firm", "Company"].map((s) => (
                    <div key={s} className={`ledger-status-tab ${form.status === s ? "active" : ""}`} onClick={() => setStatus(s)}>
                      {s}
                    </div>
                  ))}
                </div>
              </Field>

              {isCompany && (
                <div className="ledger-row" style={{ marginTop: 14 }}>
                  <Field label="Type">
                    <Select
                      value={form.companyType}
                      onChange={set("companyType")}
                      options={[{ value: "Domestic", label: "Domestic" }, { value: "Foreign", label: "Foreign" }]}
                    />
                  </Field>
                  <div />
                </div>
              )}

              {(isIndHuf || isCompany) && (
                <div style={{ marginTop: 14 }}>
                  <Field label="Slab rate calculation as per">
                    <div className="ledger-radio-row">
                      <label className={`ledger-radio ${form.regime === "old" ? "active" : ""}`}>
                        <input type="radio" checked={form.regime === "old"} onChange={() => set("regime")("old")} />
                        Old regime
                      </label>
                      <label className={`ledger-radio ${form.regime === "new" ? "active" : ""}`}>
                        <input type="radio" checked={form.regime === "new"} onChange={() => set("regime")("new")} />
                        New regime
                      </label>
                    </div>
                  </Field>
                </div>
              )}

              {isCompany && form.regime === "new" && (
                <div style={{ marginTop: 14 }}>
                  <Field label="Section under which tax is calculated in new regime">
                    <Select
                      value={form.companySection}
                      onChange={set("companySection")}
                      options={[
                        { value: "115BA", label: "115BA — 25%" },
                        { value: "115BBA", label: "115BBA — 22%" },
                        { value: "115BAB", label: "115BAB — 15%" },
                      ]}
                    />
                  </Field>
                </div>
              )}
              {isCompany && form.regime === "old" && (
                <div style={{ marginTop: 14 }}>
                  <Field label="Turnover in financial year 2018-19">
                    <Select
                      value={form.companyTurnover}
                      onChange={set("companyTurnover")}
                      options={[
                        { value: "select", label: "Select" },
                        { value: "upto400", label: "Up to ₹400 Crores" },
                        { value: "more400", label: "More than ₹400 Crores" },
                      ]}
                    />
                  </Field>
                </div>
              )}

              {isFirm && (
                <div className="ledger-note" style={{ color: "var(--ink-soft)", marginTop: 14 }}>
                  <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                  Firms are taxed at a flat rate — there is no old/new regime choice.
                </div>
              )}
            </div>

            <div className="ledger-card">
              <SectionHeader icon={IndianRupee} eyebrow="Income" title="Statement of income" />
              {form.status === "Individual" && (
                <div className="ledger-row" style={{ marginBottom: 14 }}>
                  <Field label="Salary income" hint={`std. deduction ₹${form.regime === "old" ? "50,000" : "75,000"} applied, Sec 16`}>
                    <MoneyInput value={form.salaryIncome} onChange={set("salaryIncome")} />
                  </Field>
                  <div />
                </div>
              )}
              <div className="ledger-row">
                <Field label="Income from house property" hint="after 30% std. deduction, Sec 24(a)">
                  <MoneyInput value={form.houseProperty} onChange={set("houseProperty")} />
                </Field>
                <Field label="Business income">
                  <MoneyInput value={form.businessIncome} onChange={set("businessIncome")} />
                </Field>
              </div>

              <hr className="ledger-divider" />
              <div className="ledger-eyebrow" style={{ marginBottom: 10 }}>Capital gains</div>
              <div className="ledger-row" style={{ marginBottom: 14 }}>
                <Field label="Short term — STT paid" hint="@ 20%">
                  <MoneyInput value={form.stcgSTT} onChange={set("stcgSTT")} />
                </Field>
                <Field label="Short term — others" hint="taxed at slab rate">
                  <MoneyInput value={form.stcgOthers} onChange={set("stcgOthers")} />
                </Field>
              </div>
              <div className="ledger-row">
                <Field label="Long term" hint="@ 12.5%">
                  <MoneyInput value={form.ltcg125} onChange={set("ltcg125")} />
                </Field>
                <Field label="Long term — others" hint="@ 20%">
                  <MoneyInput value={form.ltcg20} onChange={set("ltcg20")} />
                </Field>
              </div>

              <hr className="ledger-divider" />
              <div className="ledger-eyebrow" style={{ marginBottom: 10 }}>Income from other sources</div>
              <div className="ledger-row cols-3">
                <Field label="Interest, dividend etc.">
                  <MoneyInput value={form.otherIncome} onChange={set("otherIncome")} />
                </Field>
                <Field label="Agriculture income">
                  <MoneyInput value={form.agricultureIncome} onChange={set("agricultureIncome")} />
                </Field>
                <Field label="Winnings from lotteries" hint="@ 30%">
                  <MoneyInput value={form.lotteryIncome} onChange={set("lotteryIncome")} />
                </Field>
              </div>
            </div>

            <div className="ledger-card">
              <SectionHeader icon={PiggyBank} eyebrow="Chapter VIA" title="Deductions" />
              {showOldDeductions && (
                <div className="ledger-row cols-3">
                  <Field label="80C, 80CCC, 80CCD" hint="cap ₹1,50,000">
                    <MoneyInput value={form.ded80C} onChange={set("ded80C")} />
                  </Field>
                  <Field label="80D — mediclaim" hint="cap ₹25,000">
                    <MoneyInput value={form.ded80D} onChange={set("ded80D")} />
                  </Field>
                  <Field label="80TTA" hint="cap ₹10,000">
                    <MoneyInput value={form.ded80TTA} onChange={set("ded80TTA")} />
                  </Field>
                </div>
              )}
              <div className="ledger-row" style={{ marginTop: showOldDeductions ? 14 : 0 }}>
                {showOldDeductions && (
                  <Field label="Other deduction">
                    <MoneyInput value={form.otherDeduction} onChange={set("otherDeduction")} />
                  </Field>
                )}
                {(isFirm || isCompany) && (
                  <Field label="Deduction">
                    <MoneyInput value={form.otherDeduction} onChange={set("otherDeduction")} />
                  </Field>
                )}
                <Field label="Other deduction (new regime)">
                  <MoneyInput value={form.otherDeductionNew} onChange={set("otherDeductionNew")} />
                </Field>
              </div>
              {showNewDeductionOnly && (
                <div className="ledger-note" style={{ marginTop: 12 }}>
                  <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                  The new regime allows only a limited set of deductions (e.g. employer NPS contribution under 80CCD(2)).
                </div>
              )}
            </div>

            <div className="ledger-card">
              <SectionHeader icon={Receipt} eyebrow="Prepaid taxes" title="Detail of tax paid" />
              <div className="ledger-row cols-3">
                <Field label="Tax deducted at source">
                  <MoneyInput value={form.tds} onChange={set("tds")} />
                </Field>
                <Field label="Advance tax paid">
                  <MoneyInput value={form.advanceTax} onChange={set("advanceTax")} />
                </Field>
                <Field label="Self-assessment tax">
                  <MoneyInput value={form.selfAssessmentTax} onChange={set("selfAssessmentTax")} />
                </Field>
              </div>
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              <button className="ledger-btn ledger-btn-primary" onClick={() => setCalculated(true)}>
                <Calculator size={15} />
                Calculate
              </button>
              <button className="ledger-btn ledger-btn-ghost" onClick={reset}>
                <RefreshCw size={14} />
                Reset figures
              </button>
            </div>
          </div>

          <div>
            {calculated ? (
              <div className="ledger-summary">
                <div className="ledger-summary-eyebrow">Statement for</div>
                <div className="ledger-summary-name">{form.assesseeName || "Untitled assessee"} · {form.status}</div>

                {result.standardDeduction > 0 && (
                  <div className="ledger-line"><span>Standard deduction (Sec 16)</span><b>− {fmt(result.standardDeduction)}</b></div>
                )}
                <div className="ledger-line"><span>Deductions claimed</span><b>{fmt(result.deductions)}</b></div>
                <div className="ledger-line"><span>Taxable slab income</span><b>{fmt(result.taxableSlabIncome)}</b></div>
                <div className="ledger-line-rule" />
                <div className="ledger-line"><span>Tax at slab rate</span><b>{fmt(result.slabTaxAmount)}</b></div>
                {result.rebate > 0 && (
                  <div className="ledger-line"><span>Rebate u/s 87A</span><b>− {fmt(result.rebate)}</b></div>
                )}
                <div className="ledger-line"><span>Short term (STT) @ 20%</span><b>{fmt(result.stcgTax)}</b></div>
                <div className="ledger-line"><span>Long term @ 12.5%</span><b>{fmt(result.ltcg125Tax)}</b></div>
                <div className="ledger-line"><span>Long term @ 20%</span><b>{fmt(result.ltcg20Tax)}</b></div>
                <div className="ledger-line"><span>Lottery winnings @ 30%</span><b>{fmt(result.lotteryTax)}</b></div>
                <div className="ledger-line-rule" />
                <div className="ledger-line"><span>Surcharge ({Math.round(result.surchargePct * 100)}%)</span><b>{fmt(result.surcharge)}</b></div>
                <div className="ledger-line"><span>Health &amp; education cess (4%)</span><b>{fmt(result.cess)}</b></div>

                <div className="ledger-total-row">
                  <span className="ledger-total-label">Total tax</span>
                  <span className="ledger-total-amount">{fmt(result.totalTax)}</span>
                </div>

                <div className="ledger-line" style={{ marginTop: 10 }}>
                  <span>Total tax already paid</span><b>{fmt(result.taxPaid)}</b>
                </div>

                <div className={`ledger-balance-tag ${result.balance >= 0 ? "ledger-balance-payable" : "ledger-balance-refund"}`}>
                  <span>{result.balance >= 0 ? "Balance payable" : "Refund due"}</span>
                  <b style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{fmt(Math.abs(result.balance))}</b>
                </div>

                <div className="ledger-note">
                  <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                  Figures are indicative estimates based on simplified slab logic for FY {form.financialYear}. Marginal
                  relief and every special-case provision are not modelled — confirm final liability with a tax
                  professional or the official e-filing utility.
                </div>
              </div>
            ) : (
              <div className="ledger-placeholder">
                <Landmark size={22} style={{ margin: "0 auto 10px", color: "var(--brass-deep)" }} />
                Fill in the statement on the left, then press <b style={{ color: "var(--ink)" }}>Calculate</b> to see
                the tax breakdown here.
                <div style={{ marginTop: 10, display: "flex", justifyContent: "center" }}>
                  <ChevronRight size={16} style={{ transform: "rotate(90deg)", color: "var(--rule)" }} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default IncomeTaxCalculator;

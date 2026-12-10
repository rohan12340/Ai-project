import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, KeyRound, Mail, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
const COOLDOWN = 30;
const payload = (channel, value, extra = {}) =>
  JSON.stringify(channel === "email" ? { channel, email: value, ...extra } : { channel, phone: value, ...extra });
export async function requestOtp(value, channel = "sms", purpose) {
  const res = await fetch("/api/otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload(channel, value, { action: "send", purpose }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Unable to send code.");
  return data;
}
export async function confirmOtp(value, code, channel = "sms", purpose) {
  const res = await fetch("/api/otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload(channel, value, { action: "verify", code, purpose }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Verification failed.");
  return data;
}
// purpose="login": a successful verify also signs the user in (server sets the session cookie).
// purpose="reset": onVerified gets the one-time reset token as its third argument.
export default function OtpStep({ phone, onPhone, verified, onVerified, channel = "sms", purpose }) {
  const isEmail = channel === "email";
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const inputs = useRef([]);
  useEffect(() => {
    if (!cooldown) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  const send = async () => {
    setError(""); setInfo(""); setSending(true);
    try {
      const data = await requestOtp(phone, channel, purpose);
      if (data.demo && data.code) {
        setDemoCode(data.code);
        setCode(String(data.code).split(""));
        setInfo(`Demo mode — code auto-filled below. Configure ${isEmail ? "SMTP" : "Twilio"} for real delivery.`);
      } else setInfo(data.message || "Code sent. Enter the 6-digit code (expires in 5 min).");
      setCooldown(COOLDOWN);
      inputs.current[0]?.focus();
    } catch (e) { setError(e.message); }
    finally { setSending(false); }
  };
  const setDigit = (i, v) => {
    const d = v.replace(/\D/g, "").slice(-1);
    setCode((prev) => { const next = [...prev]; next[i] = d; return next; });
    if (d && i < 5) inputs.current[i + 1]?.focus();
  };
  const onKey = (i, e) => {
    if (e.key === "Backspace" && !code[i] && i > 0) inputs.current[i - 1]?.focus();
    if (e.key === "ArrowLeft" && i > 0) inputs.current[i - 1]?.focus();
    if (e.key === "ArrowRight" && i < 5) inputs.current[i + 1]?.focus();
  };
  const onPaste = (e) => {
    const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6).split("");
    if (!digits.length) return;
    e.preventDefault();
    setCode((prev) => prev.map((_, idx) => digits[idx] || ""));
    inputs.current[Math.min(digits.length, 5)]?.focus();
  };
  const verify = async (e) => {
    e?.preventDefault();
    const joined = code.join("");
    if (joined.length !== 6) { setError("Enter all 6 digits."); return; }
    setError(""); setVerifying(true);
    try {
      const data = await confirmOtp(phone, joined, channel, purpose);
      const id = (isEmail ? data.email || data.user?.email : data.phone || data.user?.phone) || phone;
      onVerified(id, data.user, data.verificationToken || data.resetToken);
    } catch (err) { setError(err.message); }
    finally { setVerifying(false); }
  };
  if (verified) return <p className="otp-done"><Check size={15} /> {phone} verified <ShieldCheck size={14} /></p>;
  const Icon = isEmail ? Mail : Smartphone;
  return (
    <div className="otp-block">
      <label>{isEmail ? "Email address" : "Mobile number"}
        <span className="otp-phone-row">
          <Icon size={15} />
          <input
            className="form-input"
            type={isEmail ? "email" : "tel"}
            value={phone}
            onChange={(e) => onPhone(e.target.value)}
            placeholder={isEmail ? "you@company.com" : "+919876543210"}
            autoComplete={isEmail ? "email" : "tel"}
          />
        </span>
      </label>
      <button type="button" className="btn btn-secondary small otp-send" onClick={send} disabled={sending || !phone.trim() || cooldown > 0}>
        {sending ? "Sending..." : cooldown > 0 ? `Resend in ${cooldown}s` : "Send code"} <KeyRound size={14} />
      </button>
      {demoCode ? <p className="otp-demo">Demo code: <b>{demoCode}</b> (auto-filled — press Verify)</p> : null}
      <div className="otp-digits" onPaste={onPaste}>
        {code.map((d, i) => (
          <input key={i} ref={(el) => (inputs.current[i] = el)} className="form-input otp-digit" inputMode="numeric" maxLength={1} value={d} aria-label={`Digit ${i + 1}`} onChange={(e) => setDigit(i, e.target.value)} onKeyDown={(e) => onKey(i, e)} />
        ))}
      </div>
      <span className="otp-actions">
        <button type="button" className="btn btn-primary small" onClick={verify} disabled={verifying || code.join("").length !== 6}>{verifying ? "Verifying..." : "Verify"} <ArrowRight size={14} /></button>
        <button type="button" className="icon-btn" onClick={send} disabled={sending || cooldown > 0} aria-label="Resend code" title="Resend code"><RefreshCw size={15} /></button>
      </span>
      {error ? <small className="form-error">{error}</small> : null}
      {info ? <small className="form-success">{info}</small> : null}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Mail, ShieldCheck } from "lucide-react";
import OtpStep, { requestOtp, confirmOtp } from "../components/OtpStep";
import { login, register as registerAccount } from "../auth";
import Brand from "../components/Brand";
import { takeReturnTo } from "../orgs";
import { useFlip } from "../motion/useFlip";
import PasswordField from "../components/PasswordField";
import { usePasswordReset } from "../components/usePasswordReset";

const RESEND_SECONDS = 30;

export default function AuthPage({ register = false }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpEmail, setOtpEmail] = useState("");
  // Sign-up has two steps: "details" (email + password), then "code" (6-digit code emailed to that address).
  const [step, setStep] = useState("details");
  const [code, setCode] = useState("");
  const [emailToken, setEmailToken] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const emailRef = useRef(null);
  const codeRef = useRef(null);
  // The sign-up card flips between steps; the form shows the step that is on screen.
  const flip = useFlip(register ? step : "login");
  const shownStep = register ? flip.shown : "login";
  const lastShown = useRef(shownStep);

  useEffect(() => {
    if (lastShown.current === shownStep) return;
    const from = lastShown.current;
    lastShown.current = shownStep;
    if (shownStep === "code") codeRef.current?.focus();
    else if (shownStep === "details" && from === "code") emailRef.current?.focus();
  }, [shownStep]);

  useEffect(() => {
    if (!cooldown) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const normalizedEmail = email.trim().toLowerCase();
  const switchMode = (next) => { setMode(next); setError(""); setMessage(""); };
  const resetFlow = usePasswordReset();
  const openReset = () => { resetFlow.reset(); resetFlow.setEmail(email); switchMode("reset"); };
  const submitReset = async (event) => {
    event.preventDefault();
    if (await resetFlow.submit()) navigate(takeReturnTo());
  };

  const sendSignupCode = async () => {
    setError(""); setMessage(""); setBusy(true);
    try {
      const data = await requestOtp(normalizedEmail, "email", "register");
      setStep("code");
      setCooldown(RESEND_SECONDS);
      if (data.demo && data.code) {
        setCode(String(data.code));
        setMessage("Demo mode: no email provider is configured, so the code is filled in for testing.");
      } else {
        setMessage(`We sent a 6-digit code to ${normalizedEmail}. It expires in 5 minutes.`);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const changeEmail = () => { setStep("details"); setCode(""); setEmailToken(""); setError(""); setMessage(""); };

  const submitRegister = async (event) => {
    event.preventDefault();
    if (step === "details") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || password.length < 8) {
        setError("Use a valid email and a password with at least 8 characters.");
        return;
      }
      await sendSignupCode();
      return;
    }
    if (!/^\d{6}$/.test(code)) { setError("Enter the 6-digit code from the email."); return; }
    setError(""); setBusy(true);
    try {
      let token = emailToken;
      if (!token) {
        token = (await confirmOtp(normalizedEmail, code, "email")).verificationToken;
        setEmailToken(token);
      }
      await registerAccount(normalizedEmail, password, { emailToken: token });
      navigate(takeReturnTo());
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const submitLogin = async (event) => {
    event.preventDefault();
    if (!normalizedEmail || !password) { setError("Enter your email and password."); return; }
    setError(""); setMessage(""); setBusy(true);
    try {
      await login(normalizedEmail, password);
      navigate(takeReturnTo());
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  // OTP sign-in: the server sets the session cookie when the code is verified.
  const onOtpSignedIn = () => { setMessage("Verified. Signing you in..."); navigate(takeReturnTo()); };

  const showLoginPassword = !register && mode === "password";
  const showSignupDetails = register && shownStep === "details";
  const showReset = !register && mode === "reset";
  const onSubmit = register ? submitRegister : showLoginPassword ? submitLogin : showReset && resetFlow.token ? submitReset : (e) => e.preventDefault();

  return (
    <div className="auth-page">
      <div className="auth-art">
        <div className="depth-rings" aria-hidden="true"><i /><i /><i /></div>
        <span className="eyebrow">NEXORA / AI</span><h1>{register ? "Your next advantage starts here." : "Welcome back to the signal."}</h1><p>One intelligent layer for the work that matters.</p>
        <div className="depth-floor" aria-hidden="true" />
      </div>
      <div className="auth-form-wrap">
      <form className="auth-form flip-shell" onSubmit={onSubmit} {...flip.shellProps}>
        <Brand icon={ShieldCheck} size={15} />
        <span className="eyebrow">{register ? "Create workspace" : "Secure access"}</span>
        <h2>{register ? (shownStep === "code" ? "Check your email." : "Start building.") : showReset ? "Reset your password." : "Sign in to your workspace."}</h2>
        {!register && !showReset ? (
          <div className="auth-tabs" role="tablist" aria-label="Sign in method">
            <button type="button" role="tab" aria-selected={mode === "password"} className={mode === "password" ? "active" : ""} onClick={() => switchMode("password")}><Mail size={14} /> Password</button>
            <button type="button" role="tab" aria-selected={mode === "email-otp"} className={mode === "email-otp" ? "active" : ""} onClick={() => switchMode("email-otp")}><Mail size={14} /> Email OTP</button>
          </div>
        ) : null}

        {showSignupDetails || showLoginPassword ? (
          <>
            <label>Work email<input ref={emailRef} className="form-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoComplete="email" required /></label>
            <label>Password<PasswordField value={password} onChange={(e) => setPassword(e.target.value)} placeholder={register ? "At least 8 characters" : "Your password"} autoComplete={register ? "new-password" : "current-password"} minLength={register ? 8 : undefined} required /></label>
            {showLoginPassword ? <p className="auth-forgot"><button type="button" onClick={openReset}>Forgot password?</button></p> : null}
          </>
        ) : null}

        {register && shownStep === "code" ? (
          <div className="auth-otp">
            <label>Verification code
              <input ref={codeRef} className="form-input otp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
                onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setError(""); }} placeholder="6-digit code" />
            </label>
            <div className="auth-code-actions">
              <button type="button" onClick={sendSignupCode} disabled={busy || cooldown > 0}>{cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}</button>
              <button type="button" onClick={changeEmail} disabled={busy}>Use a different email</button>
            </div>
          </div>
        ) : null}

        {!register && mode === "email-otp" ? (
          <div className="auth-otp">
            <OtpStep channel="email" purpose="login" phone={otpEmail} onPhone={setOtpEmail} verified={false} onVerified={onOtpSignedIn} />
          </div>
        ) : null}

        {showReset && !resetFlow.token ? (
          <div className="auth-otp">
            <OtpStep channel="email" purpose="reset" phone={resetFlow.email} onPhone={resetFlow.setEmail} verified={false} onVerified={resetFlow.onVerified} />
          </div>
        ) : null}
        {showReset && resetFlow.token ? (
          <>
            <p className="auth-hint">Code verified for {resetFlow.email.trim().toLowerCase()}. Choose a new password.</p>
            <label>New password<PasswordField value={resetFlow.password} onChange={(e) => resetFlow.setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" minLength={8} required /></label>
            <label>Confirm new password<PasswordField value={resetFlow.confirm} onChange={(e) => resetFlow.setConfirm(e.target.value)} placeholder="Repeat the new password" autoComplete="new-password" minLength={8} required /></label>
          </>
        ) : null}
        {showReset && resetFlow.error ? <small className="form-error" role="alert">{resetFlow.error}</small> : null}
        {error ? <small className="form-error" role="alert">{error}</small> : null}
        {message ? <small className="form-success">{message}</small> : null}

        {register ? (
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Please wait..." : shownStep === "code" ? "Verify and create account" : "Continue"} <ArrowRight size={16} /></button>
        ) : showLoginPassword ? (
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Please wait..." : "Continue"} <ArrowRight size={16} /></button>
        ) : showReset ? (
          resetFlow.token
            ? <button className="btn btn-primary" type="submit" disabled={resetFlow.busy}>{resetFlow.busy ? "Please wait..." : "Reset password"} <ArrowRight size={16} /></button>
            : <p className="auth-hint">Enter your account email and tap Send code. We'll email a 6-digit code if the account exists.</p>
        ) : (
          <p className="auth-hint">Enter your email, tap Send code, then Verify. You will be signed in automatically.</p>
        )}
        {showSignupDetails ? <p className="auth-hint">Next, we'll email you a 6-digit code to confirm this address.</p> : null}
        {showReset ? <button type="button" className="auth-back" onClick={() => switchMode("password")}><ArrowLeft size={13} /> Back to sign in</button> : null}
        <p className="auth-switch">{register ? "Already have an account? " : "New to NEXORA? "}<Link to={register ? "/login" : "/register"}>{register ? "Sign in" : "Create an account"}</Link></p>
      </form>
      </div>
    </div>
  );
}

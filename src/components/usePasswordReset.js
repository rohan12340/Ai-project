// State for the "Forgot password?" view: email + code (via OtpStep, purpose "reset"), then a new password.
import { useState } from "react";
import { resetPassword } from "../auth";

export function usePasswordReset() {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const onVerified = (_id, _user, resetToken) => { setToken(resetToken || ""); setError(""); };
  const reset = () => { setEmail(""); setToken(""); setPassword(""); setConfirm(""); setError(""); setBusy(false); };

  /** Resolves true once the password is reset and the session cookie is set. */
  const submit = async () => {
    if (password.length < 8 || password.length > 128) { setError("Use 8 to 128 characters for your new password."); return false; }
    if (password !== confirm) { setError("The two passwords don't match."); return false; }
    setError(""); setBusy(true);
    try {
      await resetPassword(email.trim().toLowerCase(), token, password);
      return true;
    } catch (e) {
      setError(e.message);
      // An expired or used token can't be retried; send the user back to request a new code.
      if (e.status === 400 && /expired|used/i.test(e.message)) setToken("");
      setBusy(false);
      return false;
    }
  };

  return { email, setEmail, token, password, setPassword, confirm, setConfirm, busy, error, onVerified, submit, reset };
}

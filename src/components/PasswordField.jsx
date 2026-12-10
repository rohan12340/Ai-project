import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/** Password input with a show/hide toggle. Extra props go to the <input>. */
export default function PasswordField({ className = "form-input", ...props }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="password-field">
      <input {...props} className={className} type={shown ? "text" : "password"} />
      <button type="button" className="password-toggle" onClick={() => setShown((s) => !s)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown}>
        {shown ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </span>
  );
}

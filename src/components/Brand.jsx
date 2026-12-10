import { Link } from "react-router-dom";
import { Aperture } from "lucide-react";

/** NEXORA/AI wordmark with the brand mark, used in the public nav, auth pages and dashboard sidebar. */
export default function Brand({ to = "/", icon: Icon = Aperture, size = 17 }) {
  return (
    <Link className="brand" to={to}>
      <span className="brand-mark"><Icon size={size} /></span>
      NEXORA<span className="brand-fade">/AI</span>
    </Link>
  );
}

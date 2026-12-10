import { Link, Outlet, useLocation } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import Brand from "../components/Brand";
import { useEffect } from "react";
import RouteStage from "../components/RouteStage";
import { startMagnetic } from "../motion/magnetic";

const links = [
  ["Features", "/features"],
  ["Pricing", "/pricing"],
  ["About", "/about"],
  ["Contact", "/contact"],
];

export default function PublicLayout() {
  const location = useLocation();
  useEffect(() => startMagnetic(), []);
  const isAuth = ["/login", "/register", "/forgot-password"].includes(location.pathname);
  return (
    <div className="site-shell">
      <header className="top-nav glass-panel">
        <Brand />
        <nav className="nav-links">{links.map(([label, path]) => <Link className={location.pathname === path ? "nav-link active" : "nav-link"} to={path} key={path}>{label}</Link>)}</nav>
        <div className="nav-actions"><Link className="nav-link" to="/login">Log in</Link><Link className="btn btn-primary small" to="/register">Start building <ArrowUpRight size={15} /></Link></div>
      </header>
      <main>
        <RouteStage><Outlet /></RouteStage>
        {isAuth ? null : <div className="depth-floor" aria-hidden="true" />}
      </main>
    </div>
  );
}

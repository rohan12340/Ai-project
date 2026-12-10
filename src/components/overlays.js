// Tracks open modal dialogs so global shortcuts (the command palette) stay out of their way.
let open = 0;

export function registerModal() {
  open += 1;
  if (typeof document !== "undefined" && open === 1) {
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    open = Math.max(0, open - 1);
    if (typeof document !== "undefined" && open === 0) {
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
    }
  };
}

export const isModalOpen = () => open > 0;

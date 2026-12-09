/* ===================================================
   script.js — Theme Toggle, Mobile Menu, Active Link
   =================================================== */

(function () {
  "use strict";

  // ———————————————————— DOM refs ————————————————————
  const html        = document.documentElement;
  const themeToggle = document.getElementById("themeToggle");
  const hamburger   = document.getElementById("hamburger");
  const navLinks    = document.getElementById("navLinks");
  const links       = document.querySelectorAll(".navbar__link");
  const sections    = document.querySelectorAll("section[id]");

  // ———————————————— Theme Toggle ————————————————
  const STORAGE_KEY = "theme";

  function setTheme(theme) {
    html.setAttribute("data-theme", theme);
    localStorage.setItem(STORAGE_KEY, theme);
  }

  function getInitialTheme() {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return stored;
    if (window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    return "light";
  }

  setTheme(getInitialTheme());

  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const current = html.getAttribute("data-theme");
      setTheme(current === "dark" ? "light" : "dark");
    });
  }

  // ———————————————— Mobile Menu ————————————————
  if (hamburger && navLinks) {
    const setMenu = (open) => {
      hamburger.classList.toggle("open", open);
      navLinks.classList.toggle("open", open);
      html.classList.toggle("menu-open", open);
      hamburger.setAttribute("aria-expanded", String(open));
      hamburger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    };
    hamburger.addEventListener("click", () => setMenu(!navLinks.classList.contains("open")));
    links.forEach((link) => link.addEventListener("click", () => setMenu(false)));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && navLinks.classList.contains("open")) { setMenu(false); hamburger.focus(); }
    });
    window.matchMedia("(min-width: 769px)").addEventListener("change", (m) => { if (m.matches) setMenu(false); });
  }

  // ———————————— Navbar hairline once the page moves ————————————
  const navbar = document.getElementById("navbar");
  if (navbar) {
    const onScroll = () => navbar.classList.toggle("is-scrolled", window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  // ———————————— Active Link on Scroll ————————————
  if (sections.length && links.length) {
    const navObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute("id");
            links.forEach((link) => {
              link.classList.toggle(
                "active",
                link.getAttribute("href") === `#${id}`
              );
            });
          }
        });
      },
      { root: null, rootMargin: "-40% 0px -60% 0px", threshold: 0 }
    );

    sections.forEach((section) => navObserver.observe(section));
  }

  // ———————— Street in 3D: three.js, loaded only when close ————————
  const depth = document.querySelector("[data-depth]");
  if (depth) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let gl = null;
    try { gl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl"); } catch (e) { gl = null; }
    if (!gl || !window.IntersectionObserver) {
      depth.remove();
    } else {
      if (reduced) depth.classList.add("depth--static");
      const io = new IntersectionObserver((es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const go = () => import("./assets/js/street3d.min.js?v=1")
          .then((m) => m.mount(depth, window.LABELMAP, { reduced }))
          .catch(() => depth.remove());
        if (window.LABELMAP) go(); else window.addEventListener("load", go, { once: true });
      }, { rootMargin: "600px 0px" });
      io.observe(depth);
    }
  }
})();

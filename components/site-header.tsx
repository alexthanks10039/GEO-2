"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

const nav = [["Услуги", "/services"], ["Калькулятор", "/calculator"], ["Кейсы", "/cases"], ["Справочник", "/knowledge"]] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Any navigation closes the menu, including Back/Forward, which never runs a link's onClick;
  // otherwise the next page would stay inert behind a menu nobody opened.
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setOpen(false);
  }

  // Mobile menu behaves like a modal (WCAG 2.4.3): focus moves into it, Tab cycles between the
  // toggle and the menu, the page behind is inert, and closing returns focus to the toggle.
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const toggle = toggleRef.current;
    const focusables = () => {
      const inPanel = Array.from(panel?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? []).filter((element) => element.tabIndex !== -1);
      return toggle ? [toggle, ...inPanel] : inPanel;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggle?.focus();
        return;
      }
      if (event.key !== "Tab") return;
      const list = focusables();
      if (!list.length) return;
      const index = list.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (index <= 0 ? list.length - 1 : index - 1) : (index === -1 || index === list.length - 1 ? 0 : index + 1);
      event.preventDefault();
      list[next].focus();
    };
    // Above 650px (the breakpoint in app/globals.css) the menu and its toggle are hidden by CSS,
    // so a menu left open while the window widens could never be closed and the page stays inert.
    const mobile = window.matchMedia("(max-width: 650px)");
    const closeWhenDesktop = () => {
      if (!mobile.matches) setOpen(false);
    };
    mobile.addEventListener("change", closeWhenDesktop);
    const outside = Array.from(document.querySelectorAll<HTMLElement>("main, footer, .skip-link"));
    outside.forEach((element) => element.setAttribute("inert", ""));
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => panel?.querySelector<HTMLElement>(".mobile-nav-link")?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      mobile.removeEventListener("change", closeWhenDesktop);
      outside.forEach((element) => element.removeAttribute("inert"));
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
      if (panel?.contains(document.activeElement)) toggle?.focus();
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <header className={"site-header" + (open ? " menu-open" : "")}>
      <div className="header-inner">
        <Link className="brand" href="/" onClick={close}>
          <span className="brand-mark" aria-hidden="true">G</span>
          <span>МАЛАЯ{" "}<br />ГЕОДЕЗИЯ</span>
        </Link>

        <nav className="nav" aria-label="Основная навигация">
          {nav.map(([title, href]) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link className={active ? "active" : ""} href={href} key={href} onClick={close} aria-current={active ? "page" : undefined}>
                {title}
              </Link>
            );
          })}
          <Link className="header-cta" href="/calculator" onClick={close}>Рассчитать</Link>
        </nav>

        <div className="header-tools">
          <ThemeToggle />
        </div>

        <button
          ref={toggleRef}
          className="mobile-menu"
          type="button"
          onClick={() => setOpen(value => !value)}
          aria-label={open ? "Закрыть меню" : "Открыть меню"}
          aria-expanded={open}
          aria-controls="mobile-navigation"
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      <div ref={panelRef} className={"mobile-nav " + (open ? "is-open" : "")} id="mobile-navigation" aria-hidden={!open} inert={!open}>
        <button className="mobile-nav-backdrop" type="button" aria-label="Закрыть меню" onClick={close} tabIndex={open ? 0 : -1} />
        <nav className="mobile-nav-panel" aria-label="Мобильная навигация">
          <div className="mobile-nav-head">
            <span className="eyebrow">NAV / 2026</span>
            <span className="mobile-nav-status"><i /> ONLINE</span>
          </div>

          <div className="mobile-nav-links">
            {nav.map(([title, href], index) => {
              const active = pathname === href || pathname.startsWith(href + "/");
              return (
                <Link
                  className={"mobile-nav-link " + (active ? "active" : "")}
                  href={href}
                  key={href}
                  onClick={close}
                  tabIndex={open ? 0 : -1}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="mobile-nav-index">0{index + 1}</span>
                  <strong>{title}</strong>
                  <ArrowUpRight size={20} />
                </Link>
              );
            })}
          </div>

          <div className="mobile-nav-bottom">
            <div>
              <span className="eyebrow">Следующий шаг</span>
              <p>Опишите задачу, а мы подберём метод и состав работ.</p>
            </div>
            <Link className="mobile-nav-cta" href="/calculator" onClick={close} tabIndex={open ? 0 : -1}>
              Рассчитать проект <ArrowUpRight size={17} />
            </Link>
          </div>
        </nav>
      </div>
    </header>
  );
}

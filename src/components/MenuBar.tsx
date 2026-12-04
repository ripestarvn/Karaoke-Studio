import { useEffect, useRef, useState } from 'react';

export interface MenuItem {
  label?: string;
  hint?: string;
  sep?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

export interface MenuDef {
  title: string;
  items: MenuItem[];
}

export function MenuBar({ menus, documentName }: { menus: MenuDef[]; documentName: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  return (
    <div className="menubar" ref={ref}>
      <div className="brand">
        <span className="dot" />
        Karaoke Studio
      </div>
      {menus.map((menu) => (
        <div
          key={menu.title}
          className={`menu-item ${open === menu.title ? 'open' : ''}`}
        >
          <button
            onClick={() => setOpen(open === menu.title ? null : menu.title)}
            onMouseEnter={() => open && setOpen(menu.title)}
          >
            {menu.title}
          </button>
          {open === menu.title && (
            <div className="menu-drop">
              {menu.items.map((item, i) =>
                item.sep ? (
                  <div className="menu-sep" key={`sep-${i}`} />
                ) : (
                  <button
                    key={`${item.label}-${i}`}
                    disabled={item.disabled}
                    onClick={() => {
                      setOpen(null);
                      item.onClick?.();
                    }}
                  >
                    <span>{item.label}</span>
                    {item.hint && <span className="hint">{item.hint}</span>}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
      <div className="spacer" />
      <div className="docname">{documentName}</div>
    </div>
  );
}

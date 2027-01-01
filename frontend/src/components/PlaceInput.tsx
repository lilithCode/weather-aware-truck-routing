import { useEffect, useId, useRef, useState } from "react";
import { searchPlaces } from "../api";
import type { Place } from "../types";

interface Props {
  label: string;
  placeholder: string;
  value: Place | null;
  onChange: (place: Place | null) => void;
}

/** A text box with place suggestions. Arrow keys, Enter and Escape all work. */
export default function PlaceInput({ label, placeholder, value, onChange }: Props) {
  const id = useId();
  const [text, setText] = useState(value?.label ?? "");
  const [options, setOptions] = useState<Place[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const typed = useRef(false);

  // Follow changes from outside, such as the swap button.
  useEffect(() => {
    if (value) setText(value.label);
  }, [value]);

  useEffect(() => {
    const query = text.trim();
    if (!typed.current || query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const places = await searchPlaces(query, controller.signal);
        setOptions(places);
        setActive(0);
        setMessage(places.length ? null : "No match in North America. Check the spelling.");
      } catch (error) {
        if (!controller.signal.aborted) setMessage((error as Error).message);
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text]);

  function choose(place: Place) {
    typed.current = false;
    setText(place.label);
    setOptions([]);
    setOpen(false);
    setMessage(null);
    onChange(place);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (!open || !options.length) return;
    if (event.key === "ArrowDown") setActive((active + 1) % options.length);
    else if (event.key === "ArrowUp") setActive((active - 1 + options.length) % options.length);
    else if (event.key === "Enter") choose(options[active]!);
    else if (event.key === "Escape") setOpen(false);
    else return;
    event.preventDefault();
  }

  function onBlur() {
    setOpen(false);
    // Someone who types "Chicago" and tabs away means the first suggestion.
    if (typed.current && options[active]) choose(options[active]);
  }

  const showList = open && options.length > 0;
  return (
    <div className="field place">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${id}-${active}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={text}
        onChange={(event) => {
          typed.current = true;
          setText(event.target.value);
          setOpen(true);
          if (value) onChange(null);
        }}
        onFocus={(event) => event.target.select()}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {showList && (
        <ul id={`${id}-list`} role="listbox" aria-label={label} className="suggestions">
          {options.map((place, i) => (
            <li
              key={place.label}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerDown={(event) => {
                event.preventDefault();
                choose(place);
              }}
              onPointerEnter={() => setActive(i)}
            >
              {place.label}
            </li>
          ))}
        </ul>
      )}
      {message && typed.current && <p className="field-note">{message}</p>}
    </div>
  );
}

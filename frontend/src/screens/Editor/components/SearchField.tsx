// Search-as-you-type field for the Editor: lists matches under the input while the user types, and only accepts a picked match
import { useEffect, useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Spinner } from '../../../components/Feedback';

type Status = 'idle' | 'loading' | 'error';

interface SearchFieldProps<T> {
  label: string;
  placeholder: string;
  disabled?: boolean;
  minLength?: number; // Characters to type before searching. 0 lists options as soon as the field is focused
  search: (text: string) => Promise<T[]>; // Options for what's typed. Wrap it in useCallback, or every render searches again
  optionKey: (option: T) => string | number;
  optionText: (option: T) => string; // What the input shows once the option is picked
  renderOption: (option: T) => ReactNode; // How the option looks in the list
  onPick: (option: T) => void;
  onClear: () => void; // The user edited the text after picking, so the pick no longer counts
  // The picked text, set by the parent. Changing it fills or empties the field from outside,
  // e.g. picking a card number fills in the name and set fields. Leave it out to let the field manage itself
  value?: string;
}

// To start over completely (e.g. when the game changes), give the field a new key
export function SearchField<T>({ label, placeholder, disabled = false, minLength = 0, search, optionKey, optionText,
  renderOption, onPick, onClear, value }: SearchFieldProps<T>) {
  const id = useId();
  const [text, setText] = useState(''); // What's in the input
  const [picked, setPicked] = useState(''); // optionText of the picked option, '' if nothing is picked
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<T[]>([]);
  const [active, setActive] = useState(0); // The highlighted option, moved with the arrow keys
  const [status, setStatus] = useState<Status>('idle');

  const tooShort = text.trim().length < minLength;

  // The parent changed the picked value (filled it in, or emptied it). Only when it differs from this field's own pick,
  // so a pick made here, or the user typing after a pick, is never overwritten
  useEffect(() => {
    if (value === undefined || value === picked) return;
    setText(value);
    setPicked(value);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps -- only react to the parent's value, not to picked

  // Search a moment after the user stops typing, so every keystroke doesn't send a request
  useEffect(() => {
    if (!open || tooShort) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      search(text.trim())
        .then((results) => {
          if (cancelled) return;
          setOptions(results);
          setActive(0);
          setStatus('idle');
        })
        .catch(() => {
          if (!cancelled) setStatus('error');
        });
    }, 200);

    // Typing again before the results come back throws this search away
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, tooShort, text, search]);

  // Keep the highlighted option in view while arrowing through a long list
  useEffect(() => {
    document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [id, active]);

  function openList() {
    if (open) return;
    setOpen(true);
    setStatus('loading');
  }

  function type(value: string) {
    setText(value);
    setStatus('loading');
    setOpen(true);
    if (picked !== '') {
      setPicked('');
      onClear();
    }
  }

  function pick(option: T) {
    const shown = optionText(option);
    setText(shown);
    setPicked(shown);
    setOpen(false);
    onPick(option);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      openList();
      setActive((index) => Math.min(index + 1, Math.max(options.length - 1, 0)));
    }
    else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    }
    else if (event.key === 'Enter') {
      // Enter picks the highlighted option instead of submitting the form
      event.preventDefault();
      const option = options[active];
      if (open && option !== undefined) pick(option);
    }
    else if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  // Only picked options count, so leaving the field without picking puts the last pick back
  function onBlur() {
    setOpen(false);
    setText(picked);
  }

  // What the list shows instead of options, if anything
  let message: string | null = null;
  if (tooShort) message = `Type ${minLength} or more characters`;
  else if (status === 'error') message = 'Search failed. Try typing again.';
  else if (options.length === 0) message = status === 'loading' ? 'Searching…' : 'No matches';

  const showOptions = open && message === null;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="search-field">
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={showOptions ? `${id}-option-${active}` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          disabled={disabled}
          value={text}
          onChange={(event) => type(event.target.value)}
          onFocus={openList}
          onClick={openList}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        />
        {open && status === 'loading' && !tooShort ? <span className="search-spin"><Spinner /></span> : null}
        {open ? (
          <ul className="search-list" id={`${id}-list`} role="listbox">
            {message !== null ? <li className="search-empty" role="presentation">{message}</li> : null}
            {showOptions ? options.map((option, index) => (
              // onMouseDown instead of onClick, so the input doesn't lose focus (and close the list) before the pick
              <li
                key={optionKey(option)}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={index === active}
                className={index === active ? 'search-option is-active' : 'search-option'}
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(option);
                }}
                onMouseEnter={() => setActive(index)}
              >
                {renderOption(option)}
              </li>
            )) : null}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

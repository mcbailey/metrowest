import { ChangeEvent } from "react";

export type FilterState = {
  season: string;
  gender: "M" | "F";
  grade: number;
  divisionno: string;
};

type Option = { value: string; label: string };

type Props = {
  filters: FilterState;
  seasonOptions: Option[];
  genderOptions: Option[];
  gradeOptions: Option[];
  divisionOptions: Option[];
  onChange: (next: FilterState) => void;
};

/** A labelled dropdown whose label is only read out: used where filters must fit on one row on phones. */
export function CompactSelect({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <select
      className={`compact-select ${className}`}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Filters({
  filters,
  seasonOptions,
  genderOptions,
  gradeOptions,
  divisionOptions,
  onChange,
}: Props) {
  const update = (key: keyof FilterState) => (e: ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    const nextValue = key === "grade" ? Number(value) : value;

    onChange({
      ...filters,
      [key]: nextValue,
      // Changing season/gender/grade invalidates the selected division.
      ...(key === "divisionno" ? {} : { divisionno: "" }),
    });
  };

  const pick = (key: "gender" | "grade", value: string) => {
    onChange({ ...filters, [key]: key === "grade" ? Number(value) : value, divisionno: "" });
  };

  return (
    <div className="filters">
      <label>
        <span className="filter-label">Season</span>
        <select value={filters.season} onChange={update("season")}>
          {seasonOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <CompactSelect
        className="phone-only"
        label="Gender"
        value={filters.gender}
        options={genderOptions}
        onChange={(v) => pick("gender", v)}
      />
      <CompactSelect
        className="phone-only"
        label="Grade"
        value={String(filters.grade)}
        options={gradeOptions}
        onChange={(v) => pick("grade", v)}
      />
      <div className="chip-group wide-only" role="group" aria-label="Gender">
        {genderOptions.map((o) => (
          <button
            type="button"
            key={o.value}
            className={`chip ${filters.gender === o.value ? "chip-active" : ""}`}
            aria-pressed={filters.gender === o.value}
            onClick={() => pick("gender", o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="chip-group wide-only" role="group" aria-label="Grade">
        {gradeOptions.map((o) => (
          <button
            type="button"
            key={o.value}
            className={`chip ${String(filters.grade) === o.value ? "chip-active" : ""}`}
            aria-pressed={String(filters.grade) === o.value}
            onClick={() => pick("grade", o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      <label>
        <span className="filter-label">Division</span>
        <select value={filters.divisionno} onChange={update("divisionno")}>
          {divisionOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

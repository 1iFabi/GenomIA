import React, { useEffect, useRef } from 'react';
import { ChevronLeft } from 'lucide-react';
import CountryInfoPanel from '../CountryInfoPanel/CountryInfoPanel';
import RegionMark from './RegionMark';
import './ContinentDeck.css';

const percent = (proportion) => `${(proportion * 100).toFixed(1)}%`;
const countries = (n) => `${n} ${n === 1 ? 'país' : 'países'}`;

// The phone's way through the globe, with what the desktop panel shows: one card per continent, swiped
// sideways to browse. Tapping a card turns the globe to its continent (swiping alone never does, so the
// page opens on the whole world); a country opens its detail in place.
const ContinentDeck = ({
  continents, shapes, groups, active, selectedRow, selectedRank, cohort,
  onPick, onOpenCountry, onBack, onRequestCohort,
}) => {
  const deck = useRef(null);
  const at = continents.findIndex((continent) => continent.key === active);
  const step = () => {
    const [first, second] = deck.current?.children || [];
    return second ? second.offsetLeft - first.offsetLeft : first?.offsetWidth || 0;
  };

  useEffect(() => {
    const el = deck.current, w = step();
    if (!el || !w || at < 0 || Math.abs(el.scrollLeft - at * w) <= w / 2) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: at * w, behavior: reduce ? 'auto' : 'smooth' });
  }, [at, selectedRow]);

  if (selectedRow) {
    const continent = continents.find((item) => item.key === active);
    return (
      <section className="cdeck-detail" aria-label={`Detalle de ${selectedRow.placeName ?? selectedRow.label}`}>
        <button type="button" className="cdeck-detail__back" onClick={onBack}>
          <ChevronLeft size={18} aria-hidden="true" />
          {continent?.label || 'Continentes'}
        </button>
        <CountryInfoPanel
          key={selectedRow.population}
          country={selectedRow}
          group={groups.find((group) => group.code === selectedRow.group)}
          rank={selectedRank}
          cohort={cohort}
          onRequestCohort={onRequestCohort}
        />
      </section>
    );
  }

  return (
    <ul className={`cdeck${at < 0 ? ' cdeck--world' : ''}`} ref={deck} aria-label="Tus orígenes por continente" data-tour="deck">
      {continents.map((continent, i) => {
        const shape = shapes[continent.key];
        return (
          <li key={continent.key} className="cdeck__card" aria-current={i === at ? 'true' : undefined}>
            <button type="button" className="cdeck__pick" aria-label={`Ver ${continent.label} en el mapa`}
              onClick={() => onPick(continent.key)}>
            <div className="cdeck__head">
              <h2 className="cdeck__name">{continent.label}</h2>
              <span className="cdeck__count">
                {countries(continent.countries)}
                {i !== at && <span className="cdeck__go"> · Ver en el mapa</span>}
              </span>
              {shape && (
                <svg className="cdeck__shape" viewBox={shape.viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                  <path className="cdeck__shape-land" d={shape.land} />
                  <path className="cdeck__shape-ancestry" d={shape.ancestry} />
                </svg>
              )}
            </div>
            <p className="cdeck__share">
              {percent(continent.proportion)}
              <span>de tu genoma</span>
            </p>
            </button>
            <ul className="cdeck__rows">
              {continent.rows.map((row) => (
                <li key={row.population} className="cdeck__unit">
                  <h3 className="cdeck__unit-head" style={{ '--share': `${(row.proportion / continent.proportion) * 100}%` }}>
                    <span className="cdeck__unit-name">{row.label}</span>
                    <span className="cdeck__value">{percent(row.proportion)}</span>
                    <span className="cdeck__bar" aria-hidden="true" />
                  </h3>
                  <ul className="cdeck__places" aria-label={`Países de ${row.label}`}>
                    {row.places.map((place) => (
                      <li key={place.code}>
                        <button
                          type="button"
                          aria-label={`${place.name}: ${row.label}, ${percent(row.proportion)} de tu genoma`}
                          onClick={() => onOpenCountry({ ...row, country_code: place.code })}
                        >
                          <RegionMark row={{ flag: place.code }} className="cdeck__flag" width="24" height="17" />
                          <span className="cdeck__country">{place.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
};

export default ContinentDeck;

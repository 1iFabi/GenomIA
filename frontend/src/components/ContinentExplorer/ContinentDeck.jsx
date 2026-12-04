import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import CountryInfoPanel from '../CountryInfoPanel/CountryInfoPanel';
import RegionMark from './RegionMark';
import './ContinentDeck.css';

const percent = (proportion) => `${(proportion * 100).toFixed(1)}%`;

// The phone's way through the globe, one level at a time like the desktop's Mundo › continente › país:
// first only the continents, then the picked continent's populations and countries, then a country's detail.
const ContinentDeck = ({
  continents, groups, active, selectedRow, selectedRank, cohort,
  onPick, onWorld, onOpenCountry, onBack, onRequestCohort,
}) => {
  const continent = continents.find((item) => item.key === active);

  if (selectedRow) {
    return (
      <section className="cdeck-detail" aria-label={`Detalle de ${selectedRow.placeName ?? selectedRow.label}`}>
        <button type="button" className="cdeck__back" onClick={onBack}>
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

  if (continent) {
    return (
      <section className="cdeck cdeck--in" key={continent.key} aria-labelledby="cdeck-title" data-tour="deck">
        <button type="button" className="cdeck__back" onClick={onWorld}>
          <ChevronLeft size={18} aria-hidden="true" />
          Mundo
        </button>
        <header className="cdeck__head">
          <h2 id="cdeck-title" className="cdeck__title">{continent.label}</h2>
          <span className="cdeck__share">{percent(continent.proportion)}</span>
        </header>
        <ul className="cdeck__units">
          {continent.rows.map((row) => (
            <li key={row.population} className="cdeck__unit">
              <h3 className="cdeck__unit-head">
                <span>{row.label}</span>
                <span className="cdeck__value">{percent(row.proportion)}</span>
              </h3>
              <span className="cdeck__bar" style={{ '--share': `${(row.proportion / continent.proportion) * 100}%` }} aria-hidden="true" />
              <ul className="cdeck__places" aria-label={`Países de ${row.label}`}>
                {row.places.map((place) => (
                  <li key={place.code}>
                    <button
                      type="button"
                      aria-label={`${place.name}: ${row.label}, ${percent(row.proportion)} de tu genoma`}
                      onClick={() => onOpenCountry({ ...row, country_code: place.code })}
                    >
                      <RegionMark row={{ flag: place.code }} className="cdeck__flag" width="20" height="14" />
                      {place.name}
                      <ChevronRight className="cdeck__chev" size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const top = continents[0]?.proportion || 1;
  return (
    <section className="cdeck" aria-labelledby="cdeck-world" data-tour="deck">
      <h2 id="cdeck-world" className="cdeck__eyebrow">
        Tus raíces en {continents.length} {continents.length === 1 ? 'continente' : 'continentes'}
      </h2>
      <ul className="cdeck__list">
        {continents.map((item) => (
          <li key={item.key}>
            <button type="button" className="cdeck__continent" aria-label={`${item.label}: ${percent(item.proportion)} de tu genoma`}
              onClick={() => onPick(item.key)}>
              <span className="cdeck__name">{item.label}</span>
              <span className="cdeck__value">{percent(item.proportion)}</span>
              <ChevronRight className="cdeck__chev" size={18} aria-hidden="true" />
              <span className="cdeck__meter" style={{ '--share': `${(item.proportion / top) * 100}%` }} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default ContinentDeck;

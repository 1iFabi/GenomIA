import React from 'react';
import './ContinentDeck.css';

const Bar = ({ className }) => <span className={`cdeck-skel ${className}`} />;

// The continent list while the results load, in the panel's own box, so the globe above already has its
// final height and nothing moves when the continents arrive.
const ContinentDeckSkeleton = () => (
  <div className="cdeck cdeck--loading" aria-hidden="true">
    <Bar className="cdeck-skel--eyebrow" />
    {[0, 1, 2].map((i) => (
      <span key={i} className="cdeck-skel__row">
        <Bar className="cdeck-skel--name" />
        <Bar className="cdeck-skel--value" />
      </span>
    ))}
  </div>
);

export default ContinentDeckSkeleton;

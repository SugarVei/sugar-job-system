import { orbitFaces } from './orbitFaces';

const rings = Object.entries(orbitFaces).map(([name, faces]) => {
  const entries = Object.entries(faces);
  const beans = entries.map(([id, features], index) => {
    const angle = index * 2 * Math.PI / entries.length;
    return {
      id,
      features,
      position: {
        left: `${50 + 50 * Math.cos(angle)}%`,
        top: `${50 + 50 * Math.sin(angle)}%`,
      },
    };
  });
  return { name, beans };
});

export default function EmojiRings() {
  return <>
    <div className="auth-orbit-frame">
      <div className="auth-orbits">
        {rings.map(({ name, beans }) => (
          <div className={`auth-orbit auth-orbit--${name}`} key={name}>
            {beans.map(({ id, features, position }) => (
              <div className="auth-bean" key={id} style={position}>
                <svg viewBox="0 0 64 64" aria-hidden="true">
                  <circle cx="32" cy="32" r="26" fill="#F4B72A" />
                  <g color="#2a2018" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    {features}
                  </g>
                </svg>
              </div>
            ))}
          </div>
        ))}
        <div className="auth-art-name">Sugar<span>.</span></div>
      </div>
    </div>
    <div className="auth-art-caption">Sugar · 让求职更有节奏</div>
  </>;
}

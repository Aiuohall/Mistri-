import { Suspense } from 'react';
import { downloadLinks, siteDescription, siteUrl } from './site';
import './landing.css';

const steps = [
  {
    title: 'Say what is wrong',
    body: 'Pick your vehicle and the problem: a flat tyre, dead battery, brakes, an engine that will not start, or towing.',
  },
  {
    title: 'Share where you are',
    body: 'Your phone sets the pickup point. Only the mechanic who takes your job sees the exact spot.',
  },
  {
    title: 'Watch them arrive',
    body: 'See the mechanic move on the map, chat in the app, and pay in cash when the work is finished.',
  },
];

const assurances = [
  {
    title: 'Checked by our staff',
    body: 'Every mechanic sends ID and workshop details, and staff approve them before they can take a job.',
  },
  {
    title: 'Cancel when plans change',
    body: 'Got moving again on your own? You can cancel a request any time before the work is completed.',
  },
  {
    title: 'Reviews from real jobs',
    body: 'Only a customer whose job was completed can review the mechanic who did it.',
  },
  {
    title: 'In Bangla and English',
    body: 'Switch the whole app between বাংলা and English with one tap.',
  },
];

const questions = [
  {
    q: 'Which vehicles does Mistri help with?',
    a: 'Cars, motorcycles, CNGs, trucks and other road vehicles. Save each vehicle once and choose it when you need help.',
  },
  {
    q: 'How do I pay the mechanic?',
    a: 'In cash, directly to the mechanic, after the work is done. You confirm the payment in the app.',
  },
  {
    q: 'Can I ask for help with two vehicles?',
    a: 'Yes. Each vehicle can have one request at a time, so two vehicles can each have their own.',
  },
  {
    q: 'I am a mechanic. How do I join?',
    a: 'Create an account in the app, choose “I am a Mechanic / Garage” and enter your workshop and ID details. You can go online once staff approve you.',
  },
  {
    q: 'What if someone is hurt or in danger?',
    a: 'Call the national emergency number, 999, first. Mistri sends mechanics, not emergency services.',
  },
];

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': siteUrl + '/#organization',
      name: 'Mistri',
      alternateName: 'মিস্ত্রি',
      url: siteUrl,
      logo: siteUrl + '/logo.png',
      areaServed: { '@type': 'Country', name: 'Bangladesh' },
    },
    {
      '@type': 'WebSite',
      '@id': siteUrl + '/#website',
      name: 'Mistri',
      url: siteUrl,
      description: siteDescription,
      publisher: { '@id': siteUrl + '/#organization' },
    },
    {
      '@type': 'FAQPage',
      mainEntity: questions.map(({ q, a }) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
  ],
};

async function Downloads() {
  const { android, ios } = await downloadLinks();
  if (!android && !ios) return null;
  return (
    <>
      {android && (
        <a className="lp-button lp-button-quiet" href={android}>
          Download for Android
        </a>
      )}
      {ios && (
        <a className="lp-button lp-button-quiet" href={ios}>
          Download for iPhone
        </a>
      )}
    </>
  );
}

/** A drawing of the app's tracking screen, built from the same parts the app uses. */
function PhonePreview() {
  return (
    <div className="lp-phone" aria-hidden="true">
      <div className="lp-phone-screen">
        <svg className="lp-map" viewBox="0 0 280 250" preserveAspectRatio="xMidYMid slice">
          <rect width="280" height="250" fill="#E9EEF0" />
          <path d="M-10 190 Q60 160 90 210 T220 235 L300 230 V260 H-10Z" fill="#CFE8DA" />
          <path d="M215 -10 q-14 60 14 100 t60 70" stroke="#BBD9EC" strokeWidth="20" fill="none" />
          <g stroke="#FFFFFF" strokeWidth="9" fill="none">
            <path d="M-10 60 H290M-10 135 H290M60 -10 V260M150 -10 V260" />
          </g>
          <path d="M20 -10 L120 260" stroke="#F6DC94" strokeWidth="13" />
          <path
            className="lp-route"
            d="M60 60 H150 V135 H212"
            stroke="#0F5C47"
            strokeWidth="5"
            fill="none"
            strokeLinejoin="round"
          />
          <circle cx="60" cy="60" r="11" fill="#0F5C47" stroke="#fff" strokeWidth="4" />
          <circle cx="212" cy="135" r="24" fill="#E5482B" opacity=".18" />
          <circle cx="212" cy="135" r="10" fill="#E5482B" stroke="#fff" strokeWidth="4" />
        </svg>
        <div className="lp-sheet">
          <p className="lp-sheet-title">Mechanic on the way</p>
          <p className="lp-sheet-meta">Family car · Flat tyre</p>
          <ol className="lp-progress">
            <li className="done">Assigned</li>
            <li className="done">On the way</li>
            <li>Arrived</li>
            <li>Working</li>
          </ol>
          <span className="lp-sheet-button">Open job chat</span>
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  return (
    <div className="lp">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, '\\u003c'),
        }}
      />
      <div className="lp-top">
        <a className="lp-brand" href="/">
          <img src="/logo.png" alt="" width={36} height={36} />
          Mistri
        </a>
        <nav aria-label="Main">
          <a href="#how">How it works</a>
          <a href="#mechanics">For mechanics</a>
          <a href="#questions">Questions</a>
        </nav>
        <a className="lp-button lp-button-small" href="mistri://">
          Sign in
        </a>
      </div>

      <main className="lp-main">
        <section className="lp-hero">
          <div>
            <h1>Broken down? Get a mechanic to where you are.</h1>
            <p className="lp-lead">
              Mistri tells verified mechanics nearby what is wrong and where you are. You see who is
              coming and follow them on the map.
            </p>
            <div className="lp-actions">
              <a className="lp-button" href="mistri://">
                Open the Mistri app
              </a>
              <Suspense fallback={null}>
                <Downloads />
              </Suspense>
            </div>
            <p className="lp-note">Open this page on the phone where Mistri is installed.</p>
          </div>
          <PhonePreview />
        </section>

        <section id="how" aria-labelledby="how-title">
          <h2 id="how-title">From stuck to moving in three steps</h2>
          <ol className="lp-steps">
            {steps.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="trust-title">
          <h2 id="trust-title">Know who is coming to help</h2>
          <dl className="lp-assurances">
            {assurances.map((item) => (
              <div key={item.title}>
                <dt>{item.title}</dt>
                <dd>{item.body}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="mechanics" className="lp-mechanics" aria-labelledby="mechanics-title">
          <div>
            <h2 id="mechanics-title">Run a garage or work on the road?</h2>
            <p>
              Go online when you are free and get an alert when a driver nearby needs help. You see
              the vehicle and the problem before you accept.
            </p>
          </div>
          <a className="lp-button lp-button-amber" href="mistri://">
            Join as a mechanic
          </a>
        </section>

        <section id="questions" aria-labelledby="questions-title">
          <h2 id="questions-title">Questions</h2>
          <div className="lp-questions">
            {questions.map(({ q, a }) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <span>Mistri · মিস্ত্রি</span>
        <span>
          In an emergency call <a href="tel:999">999</a>
        </span>
      </footer>
    </div>
  );
}

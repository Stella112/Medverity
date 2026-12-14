import { Page } from '../components/ui.tsx';

const h2 = 'text-lg font-semibold';
const list = 'list-disc space-y-1 pl-5 text-sm';

export default function About() {
  return (
    <Page title="About and limits">
      <p>
        Medverity is a medicine safety investigation desk. When patients stop responding to a medicine, the cause can be resistance, a poor
        quality batch or bad storage. It puts the evidence for each side by side, names the next best test, and keeps the case open until
        the recall, patient reviews and handovers are documented.
      </p>

      <h2 className={h2}>Who decides what</h2>
      <ul className={list}>
        <li>AI models only read photos, match names to fixed lists and draft a summary. A person confirms every reading.</li>
        <li>Fixed, published rules decide the state of each explanation. No model takes part in that.</li>
        <li>People act: they order tests, send recalls, review patients and close cases.</li>
      </ul>

      <h2 className={h2}>What it never does</h2>
      <ul className={list}>
        <li>It gives no verdict on a medicine and no treatment advice.</li>
        <li>It stores no patient names or details, only codes such as P-0001.</li>
        <li>It makes no claim about vaccine reactions.</li>
      </ul>

      <h2 className={h2}>Limits</h2>
      <ul className={list}>
        <li>All facilities, people, products, batches and results here are synthetic. Alerts marked as demo alerts are invented; the NAFDAC alert is real and links to its source.</li>
        <li>This is a demo, not a medical device. Do not use it to make decisions about real medicines or patients.</li>
        <li>The rules are screening rules with adjustable thresholds. They have not been clinically validated.</li>
        <li>Anyone can pick any demo role. Reporter links show how sign-in would work; a real deployment needs full access control.</li>
        <li>Real use would need patient consent, data-sharing agreements and a link to each hospital's record system.</li>
        <li>AI calls are capped per visitor and per day. Past the cap, only stored sample readings are available.</li>
        <li>A batch that is on no alert here may still have problems.</li>
      </ul>
    </Page>
  );
}

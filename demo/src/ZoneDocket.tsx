import type { Ref } from 'react';
import { Breakable } from './breaking';
import './zonedocket.css';

/*
 * A copy of the front page of ZoneDocket (https://zonedocket.com) as it was on 25 December 2026,
 * cut down to the parts that make good rubble. The links, the search box and the buttons are
 * only pictures of themselves: nothing here goes anywhere or sends anything.
 * Prices and trial terms are left out, because a copy of those would go out of date.
 */

interface Row {
  when: string;
  time?: string;
  address: string;
  about: string;
  status?: string;
}

const ROWS: Row[] = [
  {
    when: 'Mon Dec 7',
    time: '1:30 p.m.',
    address: '900 Lakeshore Road West',
    about: 'Mississauga · Official Plan amendment · Planning and Development Committee · 9 storeys · OZ/OPA 25-8 W2',
  },
  {
    when: 'Mon Dec 7',
    time: '1:30 p.m.',
    address: '5030 Ninth Line, 5054 Ninth Line, 5080 Ninth Line',
    about: 'Mississauga · Zoning by-law amendment · Planning and Development Committee · OZ/OPA 21-15 W10',
  },
  {
    when: 'Nov 25',
    address: '155 Wellington St W',
    about: 'Toronto · Minor variance · Committee of Adjustment · Spadina-Fort York · A0566/26TEY',
    status: 'Approved',
  },
  {
    when: 'Nov 25',
    address: '370 King St W',
    about: 'Toronto · Minor variance · Committee of Adjustment · Spadina-Fort York · A0671/26TEY',
    status: 'Approved',
  },
];

const READERS = [
  {
    id: 'designers',
    who: 'Designers and architects',
    why: 'Before you write the application, see how the committee ruled on the variances around your client’s lot, and which files to read. On Mondays, see what’s coming to the committees in your towns.',
  },
  {
    id: 'consultants',
    who: 'Planning consultants and permit firms',
    why: 'Check an address before you quote the job or meet the client, and come away with the file numbers. The Monday email puts the hearings on the committee agendas in your client towns in one list, by date.',
  },
  {
    id: 'builders',
    who: 'Builders and developers',
    why: 'Before you buy a lot, see what was approved and refused around it. On Mondays, see which lots are being severed, varied or rezoned on the streets you build on, the week they reach an agenda.',
  },
];

const Logo = () => (
  <span className="zd-mark" role="img" aria-label="ZoneDocket">
    <svg viewBox="0 0 208 160" aria-hidden="true">
      {/* Its colour is written here because the picture DOMolition takes loses fills set by CSS inside an SVG. */}
      <path fill="#f6d44a" d="M143.59 31 L45.59 129 H152 A25 25 0 0 0 177 104 V56 A25 25 0 0 0 152 31 Z" />
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M0 0 H152 A56 56 0 0 1 208 56 V104 A56 56 0 0 1 152 160 H0 V128 L96 32 H0 Z M144 32 L48 128 H152 A24 24 0 0 0 176 104 V56 A24 24 0 0 0 152 32 Z"
      />
    </svg>
    <svg viewBox="272 0 722 160" aria-hidden="true">
      <path
        fill="currentColor"
        d="M272 128V118.9L313 50.89H274.94V31.86H346.59V40.96L305.59 108.83H347.57V128ZM387.73 129.68Q376.82 129.68 369.4 125.55Q361.98 121.42 358.06 112.89Q354.15 104.35 354.15 91.06Q354.15 77.76 358.06 69.29Q361.98 60.83 369.4 56.7Q376.82 52.57 387.73 52.57Q398.51 52.57 405.99 56.7Q413.48 60.83 417.4 69.29Q421.32 77.76 421.32 91.06Q421.32 104.35 417.4 112.89Q413.48 121.42 405.99 125.55Q398.51 129.68 387.73 129.68ZM387.73 113.45Q392.07 113.45 394.73 111.56Q397.39 109.67 398.58 105.68Q399.77 101.69 399.77 95.39V86.86Q399.77 80.56 398.58 76.57Q397.39 72.58 394.73 70.69Q392.07 68.8 387.73 68.8Q383.39 68.8 380.73 70.69Q378.08 72.58 376.89 76.57Q375.7 80.56 375.7 86.86V95.39Q375.7 101.69 376.89 105.68Q378.08 109.67 380.73 111.56Q383.39 113.45 387.73 113.45ZM431.39 128V54.25H449.31L450.71 64.05H451.55Q453.78 60.27 456.79 57.68Q459.8 55.09 463.72 53.83Q467.64 52.57 472.12 52.57Q479.11 52.57 483.66 55.16Q488.21 57.75 490.52 62.93Q492.83 68.1 492.83 76.08V128H471.56V80.42Q471.56 77.9 471.07 76.08Q470.58 74.26 469.53 73.07Q468.48 71.88 466.94 71.18Q465.4 70.48 463.3 70.48Q459.94 70.48 457.56 72.37Q455.18 74.26 453.92 77.48Q452.66 80.7 452.66 85.04V128ZM536.21 129.68Q525.15 129.68 517.67 125.69Q510.18 121.7 506.4 113.17Q502.62 104.63 502.62 91.06Q502.62 77.48 506.54 69.01Q510.46 60.55 517.88 56.56Q525.29 52.57 536.07 52.57Q546.71 52.57 553.84 56.28Q560.98 59.99 564.62 68.31Q568.26 76.64 568.26 90.36V95.11H524.17Q524.31 101.55 525.43 105.82Q526.55 110.09 529.21 112.19Q531.87 114.29 536.21 114.29Q539.01 114.29 541.04 113.52Q543.07 112.75 544.47 111.14Q545.87 109.53 546.5 107.15Q547.13 104.77 547.27 101.69H568.12Q568.12 108.69 566.02 113.94Q563.92 119.18 559.86 122.68Q555.8 126.18 549.85 127.93Q543.91 129.68 536.21 129.68ZM524.31 83.64H546.43Q546.43 79.44 545.8 76.43Q545.17 73.42 543.91 71.53Q542.65 69.64 540.76 68.8Q538.87 67.97 536.21 67.97Q532.29 67.97 529.77 69.71Q527.25 71.46 525.99 74.89Q524.73 78.32 524.31 83.64ZM579.87 128V31.86H615.42Q629.27 31.86 638.37 36.97Q647.46 42.08 651.94 52.64Q656.42 63.21 656.42 79.72Q656.42 96.23 651.87 106.94Q647.32 117.64 638.23 122.82Q629.13 128 615.28 128ZM603.38 108.83H614.44Q619.06 108.83 622.41 107.43Q625.77 106.03 628.01 103.16Q630.25 100.29 631.3 95.74Q632.35 91.2 632.35 84.9V75.66Q632.35 69.36 631.3 64.75Q630.25 60.13 628.01 57.05Q625.77 53.97 622.41 52.43Q619.06 50.89 614.44 50.89H603.38ZM698.26 129.68Q687.35 129.68 679.93 125.55Q672.51 121.42 668.59 112.89Q664.68 104.35 664.68 91.06Q664.68 77.76 668.59 69.29Q672.51 60.83 679.93 56.7Q687.35 52.57 698.26 52.57Q709.04 52.57 716.52 56.7Q724.01 60.83 727.93 69.29Q731.85 77.76 731.85 91.06Q731.85 104.35 727.93 112.89Q724.01 121.42 716.52 125.55Q709.04 129.68 698.26 129.68ZM698.26 113.45Q702.6 113.45 705.26 111.56Q707.92 109.67 709.11 105.68Q710.3 101.69 710.3 95.39V86.86Q710.3 80.56 709.11 76.57Q707.92 72.58 705.26 70.69Q702.6 68.8 698.26 68.8Q693.92 68.8 691.27 70.69Q688.61 72.58 687.42 76.57Q686.23 80.56 686.23 86.86V95.39Q686.23 101.69 687.42 105.68Q688.61 109.67 691.27 111.56Q693.92 113.45 698.26 113.45ZM771.73 129.68Q761.1 129.68 753.82 125.48Q746.54 121.28 742.83 112.75Q739.13 104.21 739.13 91.06Q739.13 77.76 742.9 69.22Q746.68 60.69 753.96 56.56Q761.24 52.43 771.87 52.43Q779.01 52.43 784.82 54.18Q790.62 55.93 794.75 59.64Q798.88 63.35 801.05 69.15Q803.22 74.96 803.22 83.22H782.23Q782.23 78.04 781.18 74.82Q780.13 71.6 777.89 70.13Q775.65 68.66 771.87 68.66Q767.95 68.66 765.5 70.55Q763.06 72.44 761.87 76.43Q760.68 80.42 760.68 87V95.39Q760.68 101.27 761.8 105.26Q762.92 109.25 765.5 111.35Q768.09 113.45 772.29 113.45Q775.93 113.45 778.31 112.05Q780.69 110.65 781.88 107.43Q783.07 104.21 783.07 99.03H803.22Q803.22 106.73 801.05 112.47Q798.88 118.2 794.82 122.05Q790.76 125.9 784.96 127.79Q779.15 129.68 771.73 129.68ZM813.57 128V26.54H834.85V82.24L855.42 54.25H879.21L856.82 83.08L880.05 128H856.4L842.54 100.29L834.85 108.97V128ZM913.21 129.68Q902.16 129.68 894.67 125.69Q887.18 121.7 883.41 113.17Q879.63 104.63 879.63 91.06Q879.63 77.48 883.55 69.01Q887.46 60.55 894.88 56.56Q902.3 52.57 913.07 52.57Q923.71 52.57 930.85 56.28Q937.98 59.99 941.62 68.31Q945.26 76.64 945.26 90.36V95.11H901.18Q901.32 101.55 902.44 105.82Q903.56 110.09 906.22 112.19Q908.87 114.29 913.21 114.29Q916.01 114.29 918.04 113.52Q920.07 112.75 921.47 111.14Q922.87 109.53 923.5 107.15Q924.13 104.77 924.27 101.69H945.12Q945.12 108.69 943.02 113.94Q940.92 119.18 936.86 122.68Q932.8 126.18 926.86 127.93Q920.91 129.68 913.21 129.68ZM901.32 83.64H923.43Q923.43 79.44 922.8 76.43Q922.17 73.42 920.91 71.53Q919.65 69.64 917.76 68.8Q915.87 67.97 913.21 67.97Q909.29 67.97 906.78 69.71Q904.26 71.46 903 74.89Q901.74 78.32 901.32 83.64ZM977.31 129.68Q971.01 129.68 966.81 127.65Q962.61 125.62 960.58 121.56Q958.55 117.5 958.55 111.63V70.48H950.44V54.25H959.11L963.31 32.56H979.69V54.25H991.44V70.48H979.69V106.31Q979.69 109.81 980.87 111.56Q982.06 113.31 985.28 113.31H991.44V127.44Q989.34 128 986.82 128.56Q984.3 129.12 981.85 129.4Q979.41 129.68 977.31 129.68Z"
      />
    </svg>
  </span>
);

const Board = () => (
  <div className="zd-board-frame">
    <div className="zd-flapboard">
      <div className="zd-flapboard-top">
        <p className="zd-flapboard-title">A past issue</p>
        <p className="zd-flapboard-week">Week of December 7, 2026</p>
      </div>
      <div className="zd-flapboard-heads" aria-hidden="true">
        <span>When</span>
        <span>Address</span>
        <span>Status</span>
      </div>
      <ul className="zd-flapboard-rows">
        {ROWS.map(({ when, time, address, about, status }) => (
          <li key={address} className="zd-flaprow" data-coming={time ? '' : undefined}>
            <span className="zd-lamp" aria-hidden="true" />
            <span className="zd-flaprow-when">
              <span className="zd-flap">{when}</span>
              {time && <span className="zd-flap zd-flap-signal">{time}</span>}
            </span>
            <span className="zd-flaprow-where">
              <span className="zd-flap zd-flap-big">{address}</span>
              <span className="zd-flaprow-about">{about}</span>
            </span>
            <span className="zd-flaprow-status">{status && <span className="zd-flap">{status}</span>}</span>
          </li>
        ))}
      </ul>
    </div>
  </div>
);

export const ZoneDocket = ({ ref }: { ref: Ref<HTMLElement> }) => (
  <section ref={ref} className="zd" aria-label="A copy of ZoneDocket’s front page">
    <div className="zd-header">
      <div className="zd-wrap">
        <Breakable id="logo" name="the logo">
          <Logo />
        </Breakable>
        <Breakable id="menu" name="the menu">
          <div className="zd-nav">
            <span className="zd-navlink">Check an address</span>
            <span className="zd-navlink">Sample issue</span>
            <span className="zd-navlink">Questions</span>
            <span className="zd-navlink">Pricing</span>
            <span className="zd-navlink">Sign in</span>
            <span className="zd-btn zd-btn-paper">Start free</span>
          </div>
        </Breakable>
      </div>
    </div>

    <div className="zd-hero">
      <div className="zd-wrap">
        <Breakable id="sign" name="the sign">
          <div className="zd-label-box">
            <h2>Committee of Adjustment decisions near your project.</h2>
            <div className="zd-label-strip">
              <p>Toronto · Oakville · Burlington</p>
              <p className="zd-label-day">Toronto since 2017</p>
            </div>
          </div>
        </Breakable>

        <div className="zd-hero-body">
          <div>
            <Breakable id="search" name="the search box">
              <div className="zd-look">
                <p className="zd-label">Toronto address</p>
                <div className="zd-look-row">
                  <span className="zd-input">560 Palmerston Ave</span>
                  <span className="zd-btn">See the decisions</span>
                </div>
                <p className="zd-fine">Toronto only. Free, no account. A few checks a day.</p>
              </div>
            </Breakable>
            <Breakable id="intro" name="the introduction" className="zd-lede-piece">
              <p className="zd-lede">
                Before you file a minor variance, see what the committee did with the ones around it. ZoneDocket has
                Toronto’s decisions back to 2017, Oakville’s back to late 2021, Burlington’s since February 2026 and a
                handful from Milton. And every Monday, a free email lists the planning items coming up in those four
                towns and Mississauga, each with a link to the town’s own site, and its address and file number when we
                have them.
              </p>
            </Breakable>
          </div>
          <Breakable id="board" name="the hearings board">
            <Board />
          </Breakable>
        </div>
      </div>
    </div>

    <div className="zd-section">
      <div className="zd-wrap">
        <Breakable id="readers" name="the heading" className="zd-readers-heading">
          <h2>Made for the people who build, design and plan in the GTA.</h2>
        </Breakable>
        <ul className="zd-who">
          {READERS.map(({ id, who, why }) => (
            <li key={id}>
              <Breakable id={id} name={`the row for ${who.toLowerCase()}`}>
                <div className="zd-who-row">
                  <h3>{who}</h3>
                  <p>{why}</p>
                </div>
              </Breakable>
            </li>
          ))}
        </ul>
      </div>
    </div>
  </section>
);

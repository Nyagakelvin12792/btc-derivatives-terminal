import { useId, useRef } from 'react';
import { Activity, ChartNoAxesColumn, MessageSquareText, ScanLine, X } from 'lucide-react';
import type { MarketVenue } from '../../lib/binance/types';
import {
    formatDelta,
    formatOI,
    type strikeMetrics,
    panelBias,
    positioning,
    type Changes,
    type Side,
    type Tape,
    type WallFlow,
    type wallRead,
} from '../../lib/options/major-walls';

type Row = {
    side: Side;
    strike: number;
    change: Changes;
    pair: ReturnType<typeof strikeMetrics>;
    flow: WallFlow | null | undefined;
    read: ReturnType<typeof wallRead>;
};

const amount = new Intl.NumberFormat('en-US', {
    notation: 'compact',
    currency: 'USD',
    style: 'currency',
    maximumFractionDigits: 2,
    signDisplay: 'exceptZero',
});
const price = (v: number) => '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
const pct = (v: number) => (v > 0 ? '+' : '') + v.toFixed(1) + '%';

function describe(r: Row, tape: Tape) {
    const name = price(r.strike) + ' ' + r.side + ' wall';
    const { label, direction } = r.read;
    if (!direction || !tape) return price(r.strike) + ' ' + r.side + ' · ' + r.read.reason;
    if (!r.read.tested)
        return (
            'At the ' +
            name +
            ', flow points ' +
            (direction > 0 ? 'up' : 'down') +
            '. Price has yet to confirm a move at this level.'
        );
    const closes = tape.bars.slice(-2).map((b) => price(b.close));
    const action =
        label === 'Bounced'
            ? 'bounced off'
            : label === 'Rejected'
              ? 'was rejected at'
              : direction > 0
                ? 'broke above'
                : 'broke below';
    const edge = r.strike * (direction > 0 ? 1.001 : 0.999);
    return (
        'BTC ' +
        action +
        ' the ' +
        name +
        '. The last two one-minute closes were ' +
        closes.join(' and ') +
        ', both ' +
        (direction > 0 ? 'above ' : 'below ') +
        price(edge) +
        '.'
    );
}

function structure(r: Row) {
    const c = r.change;
    const side = r.pair[r.side].level;
    const delta =
        side?.optionDelta == null
            ? ''
            : (side.expiries.length > 1 ? 'OI-weighted ' : '') +
              r.side +
              ' delta is ' +
              formatDelta(side.optionDelta) +
              (c?.optionDelta == null ? '' : ' (' + formatDelta(c.optionDelta) + ' over 15 min)') +
              '. ';
    const oiText = (kind: Side) => {
        const { level, change } = r.pair[kind];
        if (!level) return kind + ' OI is unavailable';
        return (
            kind +
            ' OI is ' +
            formatOI(level.oi) +
            ' BTC' +
            (change?.oi == null ? '' : ' (' + pct(change.oi) + ')')
        );
    };
    const detail =
        'At ' +
        price(r.strike) +
        ', ' +
        oiText('call') +
        ' and ' +
        oiText('put') +
        '. ' +
        delta.charAt(0).toUpperCase() +
        delta.slice(1);
    if (!c || c.oi == null || c.dex == null || c.gex == null)
        return detail + 'A comparable 15-minute snapshot is missing. Positioning cannot be assessed yet.';
    const context = positioning(c);
    const lead =
        context === 'Building'
            ? 'Exposure is building'
            : context === 'Unwinding'
              ? 'Exposure is unwinding'
              : context === 'Diverging'
                ? 'Positioning is split'
                : 'Open interest is flat';
    return (
        detail +
        lead +
        ' on the ' +
        r.side +
        ' side. Gross DEX ' +
        pct(c.dex) +
        ' and gross GEX ' +
        pct(c.gex) +
        '.'
    );
}

export function WallExplanation({
    summary,
    rows,
    tape,
    venue,
    end,
}: {
    summary: ReturnType<typeof panelBias<Row>>;
    rows: Row[];
    tape: Tape;
    venue: MarketVenue;
    end?: number;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const id = useId();
    const { direction, focus, tested, label } = summary;
    const venueName = venue === 'BINANCE_PERP' ? 'Binance perpetuals' : 'Binance spot';
    const next =
        direction && tape
            ? rows
                  .filter(
                      (r) =>
                          !focus.includes(r) &&
                          (direction > 0
                              ? r.side === 'call' && r.strike > tape.close
                              : r.side === 'put' && r.strike < tape.close),
                  )
                  .sort((a, b) => Math.abs(a.strike - tape.close) - Math.abs(b.strike - tape.close))[0]
            : null;
    const main = focus[0];
    const flowRows = focus.filter((r, i) => r.flow && focus.findIndex((x) => x.strike === r.strike) === i);
    const qualifier = !direction
        ? 'A directional read needs agreement between the two options flows and venue CVD.'
        : tested && main
          ? 'A one-minute close back inside the ' +
            price(main.strike * 0.999) +
            '–' +
            price(main.strike * 1.001) +
            ' band would no longer confirm the move.'
          : 'This is flow pressure only. A wall test and two closes beyond the same edge of the band would confirm a move.';
    return (
        <>
            <button
                type="button"
                className="mw-why"
                aria-haspopup="dialog"
                aria-controls={id}
                onClick={() => ref.current?.showModal()}
            >
                <MessageSquareText size={15} aria-hidden="true" />
                Why this bias?
            </button>
            <dialog
                ref={ref}
                id={id}
                aria-labelledby={id + '-title'}
                className="mw-dialog"
                onClick={(e) => {
                    if (e.target !== e.currentTarget) return;
                    const b = e.currentTarget.getBoundingClientRect();
                    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
                        e.currentTarget.close();
                }}
            >
                <div className="mw-title">
                    <div>
                        <div className="mw-eyebrow">
                            BTC · 15 MIN {end ? ' / ' + new Date(end).toISOString().slice(11, 16) + ' UTC' : ''}
                        </div>
                        <h3 id={id + '-title'}>
                            <span data-tone={direction > 0 ? 'up' : direction < 0 ? 'down' : 'flat'}>{label}</span>
                            {direction !== 0 && ' bias'}
                        </h3>
                    </div>
                    <button type="button" aria-label="Close explanation" onClick={() => ref.current?.close()}>
                        <X size={19} />
                    </button>
                </div>
                <div className="mw-copy">
                    <h4>
                        <Activity size={16} />
                        What happened
                    </h4>
                    {focus.length ? (
                        focus.map((r) => <p key={r.side + r.strike}>{describe(r, tape)}</p>)
                    ) : (
                        <p>There is no eligible wall near spot in the displayed selection.</p>
                    )}
                    <h4>
                        <ChartNoAxesColumn size={16} />
                        {direction ? 'Why the signals agree' : 'What the flow shows'}
                    </h4>
                    {direction !== 0 && (
                        <p>
                            The options trades show {direction > 0 ? 'positive' : 'negative'} net delta while{' '}
                            {direction > 0 ? 'buyers' : 'sellers'} led on {venueName}.
                        </p>
                    )}
                    {flowRows.map((r) => (
                        <p key={r.strike}>
                            At {price(r.strike)}, Net Drift was <b>{amount.format(r.flow!.net)}</b>.{' '}
                            {r.flow!.deltaUsd == null ? (
                                'Estimated Delta Flow is unavailable.'
                            ) : (
                                <>
                                    Estimated Delta Flow was <b>{amount.format(r.flow!.deltaUsd)}</b>.
                                </>
                            )}
                        </p>
                    ))}
                    <p>
                        {tape ? (
                            tape.delta === 0 ? (
                                'Aggressive buying and selling were balanced on ' + venueName + '.'
                            ) : (
                                <>
                                    {direction ? 'Aggressive' : 'On ' + venueName + ', aggressive'}{' '}
                                    {tape.delta > 0 ? 'buying exceeded selling' : 'selling exceeded buying'} by{' '}
                                    <b>{Math.abs(tape.delta).toFixed(1)} BTC</b>.
                                </>
                            )
                        ) : (
                            'Waiting for matching closed Binance bars. CVD is unavailable.'
                        )}
                    </p>
                    {focus.length > 0 && <p>{structure(focus[0])}</p>}
                    <h4>
                        <ScanLine size={16} />
                        {direction ? 'What could change the read' : 'What would clarify the read'}
                    </h4>
                    <p>{qualifier}</p>
                    {next && (
                        <p>
                            The next {next.side} wall on this panel is <b>{price(next.strike)}</b>.{' '}
                            {next.read.label === 'Mixed'
                                ? 'The signals there disagree.'
                                : next.read.label === 'Thin'
                                  ? 'Trading there is thin.'
                                  : ''}
                        </p>
                    )}
                </div>
                <div className="mw-caution">
                    Experimental ·{' '}
                    {tested
                        ? 'Recent tests take priority over flow alone.'
                        : 'The nearest eligible walls drive this reading.'}{' '}
                    Strength measures exposure, not the odds of a hold.
                </div>
            </dialog>
        </>
    );
}

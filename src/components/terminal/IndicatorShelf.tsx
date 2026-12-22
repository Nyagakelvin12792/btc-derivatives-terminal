import { Copy, Eye, EyeOff, Plus, Settings, Trash2 } from 'lucide-react';

export const studyNames = {
    vw: 'VWAP',
    av: 'Anchored VWAP',
    vp: 'Volume Profile',
    delta: 'Delta Profile',
    tpo: 'TPO',
};
export type StudyKey = keyof typeof studyNames;
type Row = {
    id: string;
    name: string;
    color: string;
    hidden: boolean;
    locked?: boolean;
    time: number;
    end?: number;
    profile?: boolean;
};
type Action = 'toggle' | 'settings' | 'start' | 'end' | 'copy' | 'remove';
const date = (time: number) => new Date(time * 1000).toISOString().slice(5, 16).replace('T', ' ');

export function IndicatorShelf({
    rows,
    ready,
    add,
    act,
}: {
    rows: Row[];
    ready: boolean;
    add: (kind: StudyKey) => void;
    act: (id: string, action: Action) => void;
}) {
    return (
        <section className="v2-shelf" data-testid="indicator-shelf">
            <h3>Add to chart</h3>
            <div className="v2-add">
                {(Object.keys(studyNames) as StudyKey[]).map((k) => (
                    <button
                        type="button"
                        key={k}
                        disabled={!ready}
                        data-testid={'add-study-' + k}
                        onClick={() => add(k)}
                    >
                        <Plus size={13} />
                        {studyNames[k]}
                    </button>
                ))}
            </div>
            <p>
                {ready
                    ? 'Add again for another copy. Choose Move to change the start candle.'
                    : 'Waiting for chart history…'}
            </p>
            {rows.length > 0 && <h3>On this chart · {rows.length}</h3>}
            {rows.map((r) => (
                <div key={r.id} className="v2-instance" data-study={r.id}>
                    <div>
                        <i style={{ background: r.color }} />
                        <strong style={{ opacity: r.hidden ? 0.55 : 1 }}>{r.name}</strong>
                        <button
                            type="button"
                            aria-label={(r.hidden ? 'Show ' : 'Hide ') + r.name}
                            onClick={() => act(r.id, 'toggle')}
                        >
                            {r.hidden ? <EyeOff /> : <Eye />}
                        </button>
                        <button
                            type="button"
                            aria-label={'Settings for ' + r.name}
                            disabled={r.locked}
                            onClick={() => act(r.id, 'settings')}
                        >
                            <Settings />
                        </button>
                        <button type="button" aria-label={'Duplicate ' + r.name} onClick={() => act(r.id, 'copy')}>
                            <Copy />
                        </button>
                        <button
                            type="button"
                            aria-label={'Remove ' + r.name}
                            disabled={r.locked}
                            onClick={() => act(r.id, 'remove')}
                        >
                            <Trash2 />
                        </button>
                    </div>
                    <div>
                        <span>
                            {date(r.time)}
                            {r.end ? ' – ' + date(r.end) : ''} UTC
                        </span>
                        <button type="button" disabled={r.locked} onClick={() => act(r.id, 'start')}>
                            Move
                        </button>
                        {r.profile && (
                            <button type="button" disabled={r.locked} onClick={() => act(r.id, 'end')}>
                                End
                            </button>
                        )}
                    </div>
                </div>
            ))}
            <h3>Base layers</h3>
        </section>
    );
}

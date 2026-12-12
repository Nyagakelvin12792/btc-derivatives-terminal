'use client';
import {useEffect,useRef} from 'react';

export type DraftLevel = 'Entry' | 'Stop' | 'Target';
export interface OrderDraft {
    Entry: number;
    Stop: number;
    Target: number;
    market: boolean;
    quantity: number;
    move: (key: DraftLevel, price: string) => void;
}

export function OrderDraftOverlay({draft, toY, toPrice}: {
    draft: OrderDraft;
    toY: (price:number)=>number|null|undefined;
    toPrice: (y:number)=>number|null|undefined;
}) {
    const offset = useRef(0);
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let frame = 0;
        function paint() {
            const el = root.current;
            if (!el) return;
            for (const line of Array.from(el.children) as HTMLElement[]) {
                const price = draft[line.dataset.level as DraftLevel];
                const y = toY(price);
                line.hidden = !price || y == null || !Number.isFinite(y);
                if (!line.hidden) {
                    const visibleY = Math.min(el.clientHeight-34,Math.max(30,y!));
                    const edge = y! < visibleY ? '↑ Above' : y! > visibleY ? '↓ Below' : '';
                    const badge = line.querySelector('span');
                    if (badge && badge.textContent!==edge) badge.textContent=edge;
                    line.style.borderColor=edge?'transparent':'currentColor';
                    const transform = 'translateY(' + visibleY + 'px)';
                    if (line.style.transform !== transform) line.style.transform = transform;
                }
            }
            frame = requestAnimationFrame(paint);
        }
        paint();
        return () => cancelAnimationFrame(frame);
    }, [draft,toY]);
    return <div ref={root} className="absolute inset-0 z-40 overflow-hidden pointer-events-none">
        {(['Entry','Stop','Target'] as const).map((key,i)=>{
            const locked = draft.market && key === 'Entry';
            return <div key={key} data-level={key} className="absolute inset-x-0 top-0 border-t border-dashed"
                style={{color:['#60b9ff','#ff7979','#42d8ac'][i]}}>
                <button type="button" disabled={locked} aria-label={'Draft '+key}
                    className="absolute pointer-events-auto touch-none rounded bg-slate-950 px-2 py-1 text-xs tabular-nums"
                    style={{left:[5,34,62][i]+'%',bottom:0,cursor:locked?'default':'ns-resize'}}
                    onPointerDown={e=>{e.stopPropagation();offset.current=e.clientY-(root.current?.getBoundingClientRect().top ?? 0)-(toY(draft[key]) ?? 0);e.currentTarget.setPointerCapture(e.pointerId);}}
                    onPointerMove={e=>{
                        if(locked || !e.currentTarget.hasPointerCapture(e.pointerId) || !root.current) return;
                        e.stopPropagation();
                        const price=toPrice(e.clientY-offset.current-root.current.getBoundingClientRect().top);
                        if(price && price>0) draft.move(key,price.toFixed(1));
                    }}>
                    <span /> Draft {key} {draft[key].toFixed(1)} {key==='Entry' && draft.quantity.toFixed(4)+' BTC'}
                </button>
            </div>;
        })}
    </div>;
}

import React, { useState, useEffect } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { ShelfItem } from '../types';

const MOCK_SHELF_ITEMS: ShelfItem[] = [
    { id: '1', type: 'file', content: 'Guide.pdf', title: 'User Guide', timestamp: Date.now() - 10000000, rotation: -3, color: 'rose' },
    { id: '2', type: 'image', content: 'https://picsum.photos/200/200', title: 'Summer Memory', timestamp: Date.now() - 5000000, rotation: 4, color: 'white' },
    { id: '3', type: 'note', content: 'Remember to backup the database before the migration.', title: 'To-Do Note', timestamp: Date.now() - 200000, rotation: 2, color: 'yellow' },
];

const CreamyShelf: React.FC = () => {
    const { t } = useLanguage();
    const [items, setItems] = useState<ShelfItem[]>(MOCK_SHELF_ITEMS);
    const [sortBy, setSortBy] = useState<'time' | 'type'>('time');

    // Paste event listener
    useEffect(() => {
        const handlePaste = (e: ClipboardEvent) => {
            const clipboardData = e.clipboardData;
            if (!clipboardData) return;

            const text = clipboardData.getData('text');
            if (text) {
                const newItem: ShelfItem = {
                    id: Date.now().toString(),
                    type: 'note',
                    content: text,
                    title: `Note ${new Date().toLocaleTimeString()}`,
                    timestamp: Date.now(),
                    rotation: Math.random() * 6 - 3,
                    color: ['yellow', 'blue', 'rose', 'green'][Math.floor(Math.random() * 4)]
                };
                setItems(prev => [newItem, ...prev]);
                // Optional: Show toast notification
                console.log("Pasted text");
            }
        };

        window.addEventListener('paste', handlePaste);
        return () => window.removeEventListener('paste', handlePaste);
    }, []);

    // Sorting logic
    const sortedItems = [...items].sort((a, b) => {
        if (sortBy === 'time') return b.timestamp - a.timestamp;
        if (sortBy === 'type') return a.type.localeCompare(b.type);
        return 0;
    });

    const getIcon = (type: string) => {
        switch(type) {
            case 'note': return 'sticky_note_2';
            case 'image': return 'image';
            default: return 'description';
        }
    };

    const formatTime = (ms: number) => {
        return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    };

    return (
        <div className="flex h-full w-full bg-[#fdfaf6] relative overflow-hidden">
             {/* Background Pattern */}
             <div className="absolute inset-0 opacity-[0.03] pointer-events-none" 
                  style={{ backgroundImage: 'radial-gradient(#000 1px, transparent 1px)', backgroundSize: '20px 20px' }}>
             </div>

             <div className="flex-1 flex flex-col relative z-10">
                <header className="h-24 px-8 flex items-end justify-between pb-6">
                    <div>
                        <h1 className="text-4xl font-extrabold text-slate-800 tracking-tight">{t('shelf.title')}</h1>
                        <p className="text-slate-400 font-medium italic mt-1">{t('shelf.subtitle')}</p>
                    </div>
                </header>

                <div className="flex-1 p-8 pt-0 flex items-center justify-center relative">
                    {/* The Shelf Container (Canvas) */}
                    <div className="w-full h-full bg-white/40 backdrop-blur-xl rounded-[40px] border border-white shadow-[inset_0_0_40px_rgba(255,255,255,0.8)] p-12 flex flex-wrap content-start gap-12 overflow-y-auto">
                        
                        {items.map(item => (
                            <div 
                                key={item.id}
                                className={`w-40 h-auto min-h-[160px] bg-white shadow-float p-4 hover:scale-105 transition-all duration-300 cursor-grab active:cursor-grabbing group relative flex flex-col`}
                                style={{ transform: `rotate(${item.rotation}deg)` }}
                            >
                                <div className="absolute -top-3 -right-3 size-8 bg-white rounded-full shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all scale-75 group-hover:scale-100 cursor-pointer hover:bg-red-50 text-red-500" onClick={() => setItems(items.filter(i => i.id !== item.id))}>
                                     <span className="material-symbols-outlined text-sm">close</span>
                                </div>
                                
                                {item.type === 'note' && (
                                    <div className={`flex-1 bg-${item.color}-50 p-2 flex flex-col gap-2`}>
                                        <div className="flex gap-2 items-center text-xs font-bold text-slate-500">
                                            <span className="material-symbols-outlined text-base">sticky_note_2</span>
                                            <span className="truncate">{item.title}</span>
                                        </div>
                                        <p className="text-[10px] text-slate-600 leading-relaxed line-clamp-6">{item.content}</p>
                                    </div>
                                )}

                                {item.type === 'image' && (
                                    <div className="flex-1 flex flex-col gap-2">
                                        <div className="w-full h-24 bg-slate-200 overflow-hidden">
                                            <img src={item.content} className="w-full h-full object-cover" alt="Shelf Item" />
                                        </div>
                                        <p className="text-center text-[10px] text-slate-500 italic">{item.title}</p>
                                    </div>
                                )}

                                {item.type === 'file' && (
                                    <div className="flex-1 flex flex-col items-center justify-center gap-2 border-2 border-slate-100 bg-slate-50">
                                         <span className="material-symbols-outlined text-4xl text-slate-400">description</span>
                                         <span className="text-[10px] font-bold text-slate-500 uppercase px-2 text-center">{item.content}</span>
                                    </div>
                                )}
                            </div>
                        ))}

                        {/* Drag Target */}
                        <div className="w-40 h-40 rounded-3xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-300 hover:bg-white/50 hover:border-primary/50 hover:text-primary transition-all">
                            <span className="material-symbols-outlined text-4xl mb-2">add</span>
                            <span className="text-xs font-bold uppercase tracking-wider">{t('shelf.drop')}</span>
                        </div>
                    </div>
                </div>
             </div>

             {/* Right Sidebar List View */}
             <div className="w-80 bg-white/60 backdrop-blur-xl border-l border-white/50 flex flex-col z-20 shadow-xl">
                 <div className="h-20 px-6 flex items-center justify-between border-b border-gray-100">
                     <h2 className="font-bold text-slate-800">{t('shelf.list_title')}</h2>
                     <div className="flex bg-gray-100 rounded-lg p-0.5">
                         <button 
                            onClick={() => setSortBy('time')}
                            className={`px-3 py-1 rounded-md text-[10px] font-bold transition-all ${sortBy === 'time' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-400 hover:text-slate-600'}`}
                         >
                            {t('shelf.sort_time')}
                         </button>
                         <button 
                            onClick={() => setSortBy('type')}
                            className={`px-3 py-1 rounded-md text-[10px] font-bold transition-all ${sortBy === 'type' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-400 hover:text-slate-600'}`}
                         >
                            {t('shelf.sort_type')}
                         </button>
                     </div>
                 </div>

                 <div className="flex-1 overflow-y-auto p-4 space-y-3">
                     {sortedItems.map(item => (
                         <div key={item.id} className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-all flex items-start gap-3 group">
                             <div className={`size-10 rounded-lg flex items-center justify-center bg-gray-50 text-slate-500`}>
                                 <span className="material-symbols-outlined">{getIcon(item.type)}</span>
                             </div>
                             <div className="flex-1 min-w-0">
                                 <h4 className="font-bold text-sm text-slate-700 truncate">{item.title}</h4>
                                 <p className="text-[10px] text-slate-400 mt-0.5">{formatTime(item.timestamp)}</p>
                                 {item.type === 'note' && <p className="text-[10px] text-slate-500 mt-1 truncate">{item.content}</p>}
                             </div>
                             <button 
                                onClick={() => setItems(items.filter(i => i.id !== item.id))}
                                className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-50 hover:text-red-500 rounded transition-all"
                             >
                                 <span className="material-symbols-outlined text-base">close</span>
                             </button>
                         </div>
                     ))}
                     {sortedItems.length === 0 && (
                         <div className="text-center py-10 text-slate-400">
                             <span className="material-symbols-outlined text-4xl mb-2 opacity-50">inbox</span>
                             <p className="text-xs">Empty Shelf</p>
                         </div>
                     )}
                 </div>

                 <div className="p-4 border-t border-gray-100 bg-white/50">
                     <div className="grid grid-cols-2 gap-2">
                        <button className="flex items-center justify-center gap-2 px-4 py-2 bg-white border border-gray-200 text-slate-600 font-bold rounded-lg hover:bg-gray-50 transition-all text-xs">
                            <span className="material-symbols-outlined text-sm">content_copy</span>
                            {t('shelf.copy')}
                        </button>
                        <button 
                            onClick={() => setItems([])}
                            className="flex items-center justify-center gap-2 px-4 py-2 bg-white border border-gray-200 text-red-500 font-bold rounded-lg hover:bg-red-50 transition-all text-xs"
                        >
                            <span className="material-symbols-outlined text-sm">delete_sweep</span>
                            {t('shelf.clear')}
                        </button>
                     </div>
                 </div>
             </div>
        </div>
    );
};

export default CreamyShelf;
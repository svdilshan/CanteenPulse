import React, { useEffect, useState, useRef } from 'react';
import { io } from 'socket.io-client';

const socket = io('http://localhost:3001');

export default function CanteenKiosk() {
    const [status, setStatus] = useState('IDLE'); // IDLE, SUCCESS, ERROR
    const [data, setData] = useState(null);
    const [summary, setSummary] = useState([]);
    const [showAdmin, setShowAdmin] = useState(false);
    
    const successAudio = useRef(new Audio('/success-beep.mp3'));
    const errorAudio = useRef(new Audio('/error-buzzer.mp3'));

    useEffect(() => {
        socket.on('meal-confirmed', (payload) => {
            setData(payload);
            setSummary(payload.summary);
            setStatus('SUCCESS');
            
            // Audio & Voice
            successAudio.current.play();
            const speech = new SpeechSynthesisUtterance(payload.empName);
            window.speechSynthesis.speak(speech);

            // Clear after 5 seconds to prevent "stale" data
            setTimeout(() => setStatus('IDLE'), 5000);
        });

        socket.on('punch-error', (payload) => {
            setData(payload);
            setStatus('ERROR');
            errorAudio.current.play();
            setTimeout(() => setStatus('IDLE'), 3000);
        });

        return () => socket.off();
    }, []);

    return (
        <div className="h-screen w-screen bg-[#0a192f] text-white flex flex-col overflow-hidden font-sans select-none">
            
            {/* 1. TOP BAR: Daily Summary Table */}
            <div className="bg-[#112240] p-6 flex justify-around border-b border-blue-900 shadow-2xl">
                {summary.length > 0 ? summary.map(item => (
                    <div key={item.MealName} className="text-center">
                        <p className="text-blue-400 text-xl uppercase font-bold">{item.MealName}</p>
                        <p className="text-5xl font-mono text-white">{item.Count}</p>
                    </div>
                )) : <p className="text-blue-800 text-2xl uppercase font-bold tracking-[0.5em]">Canteen Live Monitor</p>}
            </div>

            {/* 2. MAIN DISPLAY AREA (Massive text for 32" Screen) */}
            <main className="flex-1 flex flex-col items-center justify-center p-10 relative">
                
                {status === 'IDLE' && (
                    <div className="text-center">
                        <div className="text-[120px] opacity-20 animate-pulse font-black">SCAN FINGER</div>
                        <div className="text-4xl text-blue-800 uppercase tracking-widest mt-4">Waiting for employee...</div>
                    </div>
                )}

                {status === 'SUCCESS' && (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-blue-600 rounded-[50px] shadow-[0_0_100px_rgba(37,99,235,0.4)] animate-in fade-in zoom-in duration-300">
                        <div className="text-blue-200 text-5xl mb-6 font-bold tracking-tighter uppercase italic">Verified • {data.mealName}</div>
                        <div className="text-[180px] leading-[1.1] font-black text-white text-center px-10 drop-shadow-2xl">
                            {data.empName.split(' ')[0]} {/* Show only first name for speed readability */}
                        </div>
                        <div className="text-7xl mt-10 font-mono bg-blue-900 px-12 py-4 rounded-full border-4 border-blue-400">
                            ID: {data.empCode}
                        </div>
                    </div>
                )}

                {status === 'ERROR' && (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-red-700 rounded-[50px] border-[10px] border-red-500 animate-bounce">
                        <div className="text-[150px] font-black">{data.message}</div>
                    </div>
                )}
            </main>

            {/* 3. HIDDEN ADMIN PANEL (Toggle with small gear icon or key press) */}
            <div className="absolute bottom-5 left-5">
                <button onClick={() => setShowAdmin(!showAdmin)} className="text-blue-900 hover:text-blue-500">⚙️</button>
                {showAdmin && (
                    <div className="bg-[#1d2d50] p-4 mt-2 rounded-xl border border-blue-500">
                        <p className="text-xs mb-2 text-blue-300">ADMIN MEAL OVERRIDE</p>
                        <div className="flex gap-2">
                            {['Auto', 'Breakfast', 'Lunch', 'Dinner'].map(meal => (
                                <button 
                                    key={meal}
                                    onClick={() => socket.emit('set-manual-meal', meal)}
                                    className="bg-blue-700 hover:bg-blue-500 px-4 py-2 rounded font-bold text-sm"
                                >
                                    {meal}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Visual branding */}
            <div className="p-4 text-center text-blue-900 font-bold tracking-widest text-xs">
                BISCHOFF GAMMA LANKA • IT DEPARTMENT 2026
            </div>
        </div>
    );
}
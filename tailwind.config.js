/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./app/**/*.{js,ts,jsx,tsx}",
        "./index.html.backup",
        "./src/**/*.{js,ts,jsx,tsx}",
        "./screens/**/*.{js,ts,jsx,tsx}",
        "./components/**/*.{js,ts,jsx,tsx}",
        "./utils/**/*.{js,ts,jsx,tsx}",
        "./*.{js,ts,jsx,tsx}"
    ],
    theme: {
        extend: {
            colors: {
                primary: 'hsl(var(--primary-h) var(--primary-s) var(--primary-l) / <alpha-value>)', // Custom Dynamic
                'primary-hover': 'hsl(var(--primary-h) var(--primary-s) var(--primary-l-hover) / <alpha-value>)',
                'primary-active': 'hsl(var(--primary-h) var(--primary-s) var(--primary-l-active) / <alpha-value>)',
                secondary: '#334155', // Slate 700
                accent: '#FFD700', // Kuning Cendrawasih
                success: '#1B4D3E', // Hijau Rimba
                warning: '#FFD700', // Kuning Cendrawasih
                danger: '#9B2226', // Merah Pinang
            },
            keyframes: {
                /*
                 * PERHATIAN pada kedua animasi di bawah: keduanya berakhir
                 * pada sebuah nilai `transform` (bukan `none`) dan memakai
                 * fill-mode `forwards`, jadi transform-nya MENETAP setelah
                 * animasinya selesai. Elemen yang punya transform menjadi
                 * containing block bagi anak `position: fixed` di dalamnya.
                 *
                 * Praktisnya: `animate-fade-in` di div akar sebuah layar
                 * membuat `fixed inset-0` di dalamnya mengacu ke kotak div
                 * itu, bukan ke layar — modalnya lalu muncul di tempat yang
                 * salah atau tidak terlihat sama sekali. Karena itu SEMUA
                 * modal di aplikasi ini dirender lewat createPortal ke
                 * <body>, bukan di tempatnya berada di pohon JSX.
                 */
                fadeIn: {
                    '0%': { opacity: '0', transform: 'translateY(10px)' },
                    '100%': { opacity: '1', transform: 'translateY(0)' },
                },
                // Dipakai panel modal (TransferHistory, ReturnHistory,
                // TravelAgentCommission). Sebelumnya `animate-scale-up`
                // dirujuk di tiga layar tapi tidak pernah didefinisikan di
                // sini, jadi kelasnya tidak menghasilkan CSS apa pun.
                scaleUp: {
                    '0%': { opacity: '0', transform: 'scale(0.96)' },
                    '100%': { opacity: '1', transform: 'scale(1)' },
                }
            },
            animation: {
                'fade-in': 'fadeIn 0.3s ease-out forwards',
                'scale-up': 'scaleUp 0.2s ease-out forwards',
            }
        },
    },
    plugins: [],
}

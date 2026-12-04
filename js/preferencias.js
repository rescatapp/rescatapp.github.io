/* Aplica la letra grande antes de dibujar la página (evita un parpadeo) */
try { if (localStorage.getItem('rescatapp-letra') === 'grande') document.documentElement.classList.add('texto-grande'); } catch (e) { /* sin almacenamiento */ }

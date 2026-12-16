# AscentLabs_Hisaab

A simple, offline‑first web app that lets you split expenses with your squad. No sign‑up, no backend, no database – everything is saved locally in your browser.

## What it does
- Create and manage multiple groups (e.g., “Goa Trip”, “Flat 4B”)  
- Add members to each group  
- Log expenses (who paid, how much, description)  
- The app automatically calculates who owes whom using the fewest possible transactions  
- All data is persisted in `localStorage` – refresh the page and everything stays

## How to run it
1. Open `index.html` in any modern browser (Chrome, Firefox, Edge, Safari).  
2. No server or installation required – the app runs completely offline.  
3. (Optional) For a live‑reload experience while developing, you can serve the folder with a simple static server, e.g.:

```bash
# Python 3
python -m http.server 5173

# Then open http://localhost:5173 in your browser
```

## Screenshot / Sample output

<img width="1771" height="802" alt="Screenshot 2026-12-16 203542" src="https://github.com/user-attachments/assets/709aa018-0132-4c6d-b48f-7c5327b2d249" />
<img width="1746" height="857" alt="Screenshot 2026-12-16 203557" src="https://github.com/user-attachments/assets/7b5c8815-4dcc-408c-a0d9-15c3c43cc859" />
<img width="1640" height="856" alt="Screenshot 2026-12-16 203612" src="https://github.com/user-attachments/assets/97929b2f-b28a-4b7e-b660-2ee019f75200" />

*The UI shows groups, members, expense logs, balance bars, and a settle‑up list that highlights who needs to pay whom with the minimum number of transactions.*

## License
MIT – feel free to fork, improve, and share!

"""The pictures shown when a link is shared: src/assets/social.jpg (the site) and social-members.jpg (the members' area).
Run it in an empty folder; it writes site.html and members.html. Open each in Chrome at 1200 x 630, take a screenshot, save as JPEG."""
import random
def page(v):
    random.seed(4)
    t={'site':('Glorious<br>Anchor','Christian news, voices and video,<br>anchored in one place.','gloriousanchor.com'),
       'members':("Come and<br>pray with us",'Choose your prayer time and join<br>the GAIN Prayer Room.','gloriousanchor.com/members')}[v]
    hz=432; cx=880
    rays=''.join(f'<path d="M{cx} {hz}L{cx-1100+i*200-34} -300L{cx-1100+i*200+46} -300Z"/>' for i in range(12))
    stars=''.join(f'<circle cx="{random.randint(20,1180)}" cy="{random.randint(14,190)}" r="{random.choice([1,1.2,1.7])}" opacity="{random.uniform(.25,.8):.2f}"/>' for _ in range(46))
    glint=''
    for i in range(44):
        y=hz+8+ (i/44)**1.35*190; w=(26+ (y-hz)*1.15)*random.uniform(.45,1.1); x=cx+random.uniform(-.34,.34)*(y-hz+34)
        glint+=f'<rect x="{x-w/2:.0f}" y="{y:.0f}" width="{w:.0f}" height="{2+(y-hz)/48:.1f}" rx="3" opacity="{random.uniform(.35,.95):.2f}"/>'
    waves=''.join(f'<path d="M0 {y}'+''.join(f'q{s/2} {-a} {s} 0t{s} 0' for _ in range(9))+f'V640H0Z" fill="{c}"/>' for y,a,s,c in [(478,7,80,'#0f3564'),(520,11,104,'#0b2850'),(570,15,136,'#071c3c')])
    anchor='<circle cx="0" cy="-196" r="33"/><path d="M0 -163V196"/><path d="M-88 -104H88"/><path d="M-176 52C-170 142 -96 196 0 196S170 142 176 52"/>'
    fl='<path d="M-180 18L-226 104L-176 88L-130 112Z"/><path d="M180 18L226 104L176 88L130 112Z"/>'
    return f'''<!doctype html><meta charset=utf-8><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;800&display=block" rel=stylesheet>
<style>*{{margin:0}}body{{width:1200px;height:630px;overflow:hidden;position:relative;font-family:"Plus Jakarta Sans",sans-serif;color:#fff}}svg{{position:absolute;inset:0}}
.t{{position:absolute;left:72px;top:0;height:630px;display:flex;flex-direction:column;justify-content:center}}
h1{{font-weight:800;font-size:{104 if v=='site' else 88}px;line-height:.98;letter-spacing:-.04em}}p{{font-weight:600;font-size:31px;line-height:1.32;margin-top:26px;color:#ffe9c2}}
b{{align-self:flex-start;margin-top:36px;font-weight:800;font-size:25px;letter-spacing:-.01em;color:#0b1f3a;background:#ffcf66;border-radius:99px;padding:12px 26px 14px}}</style>
<svg viewBox="0 0 1200 630" width="1200" height="630"><defs>
<linearGradient id=s x2=0 y2=1><stop offset=0 stop-color="#081a38"/><stop offset=.42 stop-color="#1d3f78"/><stop offset=.72 stop-color="#c66a5c"/><stop offset=1 stop-color="#ffc35c"/></linearGradient>
<radialGradient id=g><stop offset=0 stop-color="#fff6d8"/><stop offset=.2 stop-color="#ffdc85" stop-opacity=.9 /><stop offset=.55 stop-color="#ffad55" stop-opacity=.35 /><stop offset=1 stop-color="#ffad55" stop-opacity=0 /></radialGradient>
<linearGradient id=r gradientUnits=userSpaceOnUse x1=0 y1="{hz}" x2=0 y2=0><stop offset=0 stop-color="#ffe3a0" stop-opacity=.38 /><stop offset=1 stop-color="#ffe3a0" stop-opacity=0 /></linearGradient>
<linearGradient id=a gradientUnits=userSpaceOnUse x1=-150 y1=-230 x2=150 y2=220><stop offset=0 stop-color="#fff0bd"/><stop offset=.38 stop-color="#f7c14a"/><stop offset=1 stop-color="#b8721a"/></linearGradient>
<linearGradient id=k x2=1 y2=0><stop offset=0 stop-color="#071833" stop-opacity=.94 /><stop offset=.42 stop-color="#071833" stop-opacity=.72 /><stop offset=.68 stop-color="#071833" stop-opacity=0 /></linearGradient>
<linearGradient id=w x2=0 y2=1><stop offset=0 stop-color="#2a5a8e"/><stop offset=1 stop-color="#071c3c"/></linearGradient></defs>
<rect width=1200 height="{hz}" fill="url(#s)"/><g fill="#fff">{stars}</g><svg width=1200 height="{hz}"><g fill="url(#r)">{rays}</g><circle cx="{cx}" cy="{hz}" r=430 fill="url(#g)"/><circle cx="{cx}" cy="{hz}" r=104 fill="#fff4cf"/></svg>
<rect y="{hz}" width=1200 height=200 fill="url(#w)"/>{waves}<g fill="#ffd27a">{glint}</g>
<rect width=1200 height=630 fill="url(#k)"/>
<g transform="translate({cx+14} 322) rotate(9) scale(1.14)" stroke-linecap=round stroke-linejoin=round><g fill=none stroke="#5b2f12" stroke-opacity=.55 stroke-width=36 transform="translate(7 9)">{anchor}</g><g fill="#5b2f12" fill-opacity=.55 transform="translate(7 9)">{fl}</g>
<g fill=none stroke="url(#a)" stroke-width=34>{anchor}</g><g fill="url(#a)" stroke="url(#a)" stroke-width=10>{fl}</g><g fill=none stroke="#fffbe6" stroke-opacity=.5 stroke-width=6 transform="translate(-9 -6)"><path d="M0 -150V168"/><path d="M-80 -104H84"/><path d="M-166 62C-158 140 -92 190 0 192"/><path d="M-22 -205A26 26 0 0 1 2 -224"/></g></g></svg>
<div class=t><h1>{t[0]}</h1><p>{t[1]}</p><b>{t[2]}</b></div>'''
for v in('site','members'): open(v+'.html','w').write(page(v))

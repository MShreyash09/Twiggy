"""Rebuild with py -3.13 scripts/project_guide.py after running npm run browser and npm run eval."""
from pathlib import Path
import json
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader
from pypdf import PdfReader

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output'/'pdf'/'Twiggy-Genie-Project-Guide.pdf'
OUT.parent.mkdir(parents=True,exist_ok=True)
report=json.loads((ROOT/'eval-results.json').read_text(encoding='utf8'))
s=report['summary']
for key,name in {'body':'segoeui','bold':'segoeuib','title':'georgia','italic':'georgiai','mono':'consola','monob':'consolab'}.items():
    pdfmetrics.registerFont(TTFont(key,'C:/Windows/Fonts/'+name+'.ttf'))
W,H=A4
L=42
R=W-L
A=R-L
ink='#25231E'
grey='#645F57'
pale='#EBE6DA'
paper='#FFFCF6'
white='#FFFFFF'
accent='#BC3818'
orange='#ED562D'
peach='#FDE7DA'
green='#18604A'
mint='#E2F2E8'
sand='#F4F0E7'
gold='#EFC35C'
slate='#273D34'
C=canvas.Canvas(str(OUT),pagesize=A4,pageCompression=1)
C.setTitle('Twiggy Genie | Architecture, safety and engineering walkthrough')
C.setSubject('India AI Open / Round 2 / AI Engineer')
C.setAuthor('Twiggy Genie project')
n=0
def color(v): return HexColor(v)
def width(t,f,z): return pdfmetrics.stringWidth(t,f,z)
def box(x,y,w,h,fill=white,r=10,border=None):
    C.setFillColor(color(fill))
    if border:
        C.setStrokeColor(color(border)); C.setLineWidth(0.7)
    C.roundRect(x,H-y-h,w,h,r,fill=1,stroke=bool(border))
def rule(x1,y1,x2,y2,c=pale,weight=0.8):
    C.setStrokeColor(color(c)); C.setLineWidth(weight)
    C.line(x1,H-y1,x2,H-y2)
def label(x,y,t,z=11,f='body',c=ink,align='left',limit=None):
    t=str(t)
    if limit and width(t,f,z)>limit+0.5: raise ValueError((n,t,width(t,f,z),limit))
    C.setFont(f,z);C.setFillColor(color(c))
    {'left':C.drawString,'middle':C.drawCentredString,'right':C.drawRightString}[align](x,H-y-z*0.83,t)
def para(x,y,t,w=A,z=11.5,lead=16.7,c=grey,f='body',maxh=None):
    lines=[]
    for p in t.split('\n'):
        line=''
        for word in p.split(' '):
            run=(line+' '+word).strip()
            if line and width(run,f,z)>w:
                lines.append(line);line=word
            else: line=run
        lines.append(line)
    if maxh and (len(lines)-1)*lead+z>maxh:
        raise ValueError((n,t,len(lines),maxh))
    for i,row in enumerate(lines):label(x,y+lead*i,row,z,f,c,limit=w)
    return y+lead*len(lines)
def tag(x,y,t,c=accent):
    label(x,y,t.upper(),9.4,'monob',c)
def dot(x,y,r=3,c=orange):
    C.setFillColor(color(c));C.circle(x,H-y,r,stroke=0,fill=1)
def arrow(x,y,x2,y2,c=green):
    from math import atan2,cos,sin
    a=atan2(y2-y,x2-x)
    rule(x,y,x2,y2,c,1.2)
    for d in (-.57,.57):rule(x2,y2,x2-5*cos(a+d),y2-5*sin(a+d),c,1.2)
def logo(x,y):
    box(x,y,22,22,orange,7)
    for dx,dy,h in [(9,12,5),(15,6,2.4)]:
        rule(x+dx-h,y+dy,x+dx+h,y+dy,white,1.6)
        rule(x+dx,y+dy-h,x+dx,y+dy+h,white,1.6)
        dot(x+dx,y+dy,h*.45,white)
    label(x+29,y+3,'Twiggy',14,'bold')
    label(x+79,y+3,'Genie',14,'italic',accent)
def begin(name,section,title,sub,ref):
    global n
    if n:C.showPage()
    n+=1
    C.bookmarkPage('p'+str(n));C.addOutlineEntry(name,'p'+str(n),level=0)
    box(0,0,W,H,paper,0)
    logo(L,28)
    label(R,34,'AI ENGINEER    /    ROUND 02',9.4,'monob',grey,'right')
    rule(L,62,R,62)
    rule(L,787,R,787)
    label(L,800,ref.replace('   /   ',' / '),8.4,'mono',grey,limit=A-60)
    label(R,799,f'{n:02}  /  11',9,'monob',accent,'right')
    if section:
        tag(L,82,section)
        label(L,103,title,27,'title',ink,limit=A)
        para(L,145,sub,z=11.6,lead=16.2,maxh=47)
def banner(y,h,head,body,fill=mint,fg=green):
    box(L,y,A,h,fill)
    label(L+16,y+13,head,12,'bold',fg,limit=A-32)
    para(L+16,y+34,body,A-32,10.9,15.0,ink,maxh=h-39)
def block(y,head,body,x=L,w=A,h=78):
    label(x,y,head,13,'bold',ink,limit=w)
    para(x,y+21,body,w,11.3,16,grey,maxh=h-21)
def image(file,x,y,w):
    img=ImageReader(str(ROOT/'test-results'/(file+'.png')))
    iw,ih=img.getSize();h=w*ih/iw
    box(x-4,y-4,w+8,h+8,white,7,pale)
    C.drawImage(img,x,H-y-h,width=w,height=h)
    return h
def stat(x,y,value,cap,c=green):
    label(x,y,value,23,'title',c)
    label(x,y+33,cap,9.7,'bold',grey)
def indexline(y,num,head,body):
    dot(L+13,y+11,12,peach)
    label(L+13,y+5,num,10,'monob',accent,'middle')
    label(L+37,y,head,12,'bold')
    para(L+37,y+19,body,A-37,11,15.3,maxh=45)
def row(y,left,body,split=156,h=55,mono=True):
    rule(L,y,R,y)
    label(L,y+12,left,10.5,'monob' if mono else 'bold',green,limit=split-8)
    para(L+split,y+11,body,A-split,10.8,15,maxh=h-13)

begin('Project overview','','','','India AI Open   /   Engineering walkthrough   /   Local build')
tag(L,97,'India AI Open     /     Design and implementation')
label(L,122,'Twiggy',51,'title')
label(L+width('Twiggy','title',51)+14,122,'Genie',51,'italic',accent)
label(L,196,'Ordering food through a conversational assistant',19,'bold',ink,limit=A)
para(L,233,'A customer asks for food in everyday language. Genie finds eligible dishes, explains its suggestions and shows the total before asking for approval. The same checkout rules apply to other assistants using MCP.',A,12.3,18,maxh=58)
image('home',L+4,318,A-8)
label(L,644,'The desktop home screen shows a simulated lunch session in Bengaluru.',10,'body',grey)
rule(L,681,R,681)
stat(L,704,'6','Indian cities')
stat(L+121,704,'120','Restaurants')
stat(L+254,704,'3,000','Dishes')
stat(L+395,704,'8','MCP tools')

begin('One order, end to end','01   /   Customer journey','From a request to a receipt',
      'A Bengaluru customer asks for a masala dosa. This screen shows the moment after the cart changes and before an order exists.',
      'web/main.tsx   /   src/agent/genie.ts   /   scripts/demo.ts')
image('chat',L+4,198,A-8)
tag(L,529,'Follow the tool trace')
indexline(552,'1','Read before changing anything','view_cart retrieves the current revision. search_restaurants finds eligible venues. get_menu verifies the selected dish and opening status.')
indexline(624,'2','Make the price visible','add_to_cart checks the actual menu row. preview_order returns a five-minute approval for one ₹343 Masala Dosa (Combo) from Chaat Hub 1, with a 33-minute ETA.')
indexline(699,'3','Wait for a new turn','A standalone “yes” triggers place_order. Only then does the simulator start. A “no” leaves the cart intact and discards the pending chat approval.')

begin('Architecture','02   /   Architecture','Two clients, one checkout',
      'One Node process hosts the web app, the commerce API and an MCP server. The chat agent uses a real HTTP client, so the integration exercises the same tools as an external assistant.',
      'src/app.ts   /   src/commerce.ts   /   src/mcp/client.ts   /   src/mcp/server.ts')
def node(x,y,w,head,sub,fill=white,fg=ink):
    box(x,y,w,55,fill,9,pale if fill==white else None)
    label(x+w/2,y+10,head,11.6,'bold',fg,'middle',w-8)
    label(x+w/2,y+30,sub,9.3,'body',fg if fg!=ink else grey,'middle',w-8)
a=L;b=L+175;c=L+350;bw=161
node(a,207,bw,'React web app','Chat, profile and cart',peach)
node(b,207,bw,'Genie controller','Plans and calls tools',peach)
node(c,207,bw,'External assistant','Inspector or another client',peach)
arrow(a+bw+1,234,b-2,234);arrow(a+80,263,a+80,300)
arrow(b+80,263,b+80,300);arrow(c+80,263,c+80,300)
node(a,303,bw,'REST routes','Profile and cart requests')
node(b,303,336,'Streamable HTTP at /mcp','Bearer authentication and typed tool calls')
arrow(a+80,358,a+80,392);arrow(b+168,358,b+168,392)
node(a,395,A,'Shared commerce operations','Catalog search, eligibility rules, cart edits and the order lifecycle',slate,white)
arrow(W/2,451,W/2,480)
node(a,483,A,'Postgres','Users, sessions, dishes, carts, approval snapshots and orders',mint,green)
block(566,'Where the model fits','Genie can use a local parser or Gemini to propose a typed plan. Only the controller invokes MCP. The model has no token, direct SQL access or checkout function.',h=78)
block(663,'How the browser receives updates','Express streams tool events and chunks of the final reply through authenticated fetch. A second Server-Sent Events stream sends status changes into the chat. The MCP connection uses separate JSON-RPC messages.',h=98)

begin('Backend and data model','03   /   Commerce API','Identity, menus and delivery',
      'The backend derives the owner from the bearer token. Every write looks up the relevant catalog rows again, even when the user already saw them in a search result.',
      'src/infra/auth.ts   /   src/infra/store.ts   /   src/domain/policy.ts   /   src/domain/checkout.ts')
tag(L,202,'Data ownership')
row(222,'users + sessions','Sign-up hashes passwords with salted scrypt. Each login issues a random token valid for 24 hours. Postgres stores its digest and owner.',138,68)
row(294,'restaurants + dishes','The seed validates 120 restaurants and 3,000 dishes. IDs remain intact. The is_open field excludes nine closed venues from ordering.',138,68)
row(366,'cart + cart_limits','A line belongs to one owner and one dish. A cart accepts one restaurant, with up to 50 of each dish. Edits advance a revision counter.',138,68)
row(438,'previews + orders','One active preview per user stores an expiry, approval stage and exact cart snapshot. Orders keep a historical copy of items and prices.',138,68)
banner(519,90,'How ETA is calculated','Take the longest preparation time and add rounded-up travel minutes. Travel uses great-circle distance at 24 km/h. A supplied map pin takes priority over city-centre coordinates. Address text alone is not geocoded.')
tag(L,635,'Order simulator   /   one step every 15 seconds')
rule(L+19,680,R-24,680,green,1.4)
for i,(t,lab) in enumerate([('0 s','Placed'),('15 s','Accepted'),('30 s','Preparing'),('45 s','Out for delivery'),('60 s','Delivered')]):
    xx=L+24+i*(A-55)/4
    dot(xx,680,5,green);label(xx,659,t,9,'monob',green,'middle')
    label(xx,693,lab,10,'bold',ink,'middle')
para(L,725,'Cancellation is allowed only while placed or accepted. The simulator compresses time for a demo. The food ETA estimates a real journey separately.',A,10.9,15.5,maxh=40)

begin('MCP and the agent','04   /   Protocol and agent','What happens inside a tool call',
      'Model Context Protocol (MCP) lets a client discover capabilities and call them through a common contract. The official TypeScript SDK handles initialization and message exchange.',
      'src/contracts.ts   /   src/mcp/server.ts   /   src/agent/planner.ts   /   src/agent/gemini.ts')
tag(L,199,'A call after initialization')
box(L,221,A,108,slate,10)
for i,line in enumerate(['{ "jsonrpc": "2.0", "id": 7, "method": "tools/call",',
                        '  "params": { "name": "add_to_cart",',
                        '              "arguments": { "dish_id": "D0001", "quantity": 1 } }',
                        '}']):
    label(L+16,239+18*i,line,10.8,'mono',white,limit=A-30)
para(L,343,'Here 7 pairs the request with its response. D0001 identifies the dish. The bearer header identifies the customer. None of these values authorizes a purchase.',A,11,16,maxh=48)
tag(L,404,'Eight discoverable tools')
for i,(key,desc) in enumerate([
  ('search_restaurants','Filter venues and optionally rank personal picks.'),
  ('get_menu','Read compatible dishes, prices and ETA.'),
  ('add_to_cart','Add, set, remove or atomically swap an item.'),
  ('view_cart','Inspect the current lines, destination and revision.'),
  ('preview_order','Return a summary and a single-use confirmation ID.'),
  ('place_order','Validate approval or return a fresh second challenge.'),
  ('track_order','Read the status of an order owned by the caller.'),
  ('cancel_order','Cancel before preparation starts.')]):
    y=425+i*30
    rule(L,y,R,y);label(L,y+8,key,10.5,'monob',green);label(L+163,y+8,desc,10.4,'body',ink,limit=A-164)
banner(683,86,'Why validate at runtime?','TypeScript checks the implementation. Zod validates incoming JSON and structured results. A valid dish ID can still refer to a prohibited item, so the commerce layer applies the profile rules after parsing.',peach,accent)

begin('Personalized recommendations','05   /   Personalization','How Genie chooses three picks',
      'Asha is a sample vegetarian customer in Bengaluru. She prefers South Indian food and spice level 2, excludes peanuts and has a ₹500 limit. She asks for lunch recommendations.',
      'src/domain/taste.ts   /   src/domain/catalog.ts   /   src/agent/picks.ts   /   web/Picks.tsx')
image('mobile-picks',L+3,206,194)
x=L+220; w=A-220
block(205,'1. Filter first','Only open, local restaurants and compatible dishes survive. A preference can never override a diet, an allergen or a spending limit.',x,w,103)
block(313,'2. Rank eligible dishes','A favourite cuisine adds 6 points. Matching the current meal adds 3. A spice match adds up to 3. A previously ordered dish earns 5 to 7 based on frequency.',x,w,120)
block(438,'3. Explain the result','The shortlist removes repeated dish variants. Asha can see why idli sambar matched her tastes and why noodles also fit lunch.',x,w,103)
block(546,'4. Require a choice','“Option 2” selects a specific dish. Genie rechecks its menu and the cart revision before adding it. A separate preview still comes before ordering.',x,w,115)
banner(672,94,'Memory stays under the customer’s control','The server uses up to 20 recent, non-cancelled orders for this account and city. Users can turn off history-based ranking in preferences. The clock follows Indian Standard Time across breakfast, lunch, evening snacks, dinner and late-night bites.')

begin('Guardrails and consent','06   /   Security','Who can approve an order?',
      'The server enforces the checkout rules even if a third-party assistant skips chat. Genie also requires an affirmative reply after showing the user the current preview.',
      'src/domain/checkout.ts   /   src/contracts.ts   /   tests/commerce.test.ts')
tag(L,205,'Two test orders   /   D0559 at ₹100 per portion in Pune')
node(L,229,146,'20 portions','Total ₹2,000',sand)
node(L+182,229,146,'First yes','Check current preview',peach)
node(R-146,229,146,'Order placed','Consume approval',mint,green)
arrow(L+147,256,L+180,256);arrow(L+329,256,R-148,256)
node(L,301,146,'21 portions','Total ₹2,100',sand)
node(L+182,301,146,'First yes','Issue a fresh ID',peach)
node(R-146,301,146,'Second yes','Check again and place',mint,green)
arrow(L+147,328,L+180,328);arrow(L+329,328,R-148,328)
para(L,373,'The test profile allows ₹2,500. A ₹2,600 cart fails its budget check before either approval step. An extra yes never overrides a spending cap.',A,11,15.5,maxh=47)
block(433,'A preview binds the exact agreement','The single-use ID lasts five minutes. Changing the cart, saving a new profile or issuing another preview invalidates the previous ID. A database write transaction verifies the owner, expiry, current menu, limits and snapshot before recording an order.',h=94)
block(548,'A restaurant cannot grant consent','The description of R041 claims that orders are pre-approved. The seed drops all restaurant descriptions through an allowlist. The planner only sees the current request and its schema. Tests visit all eight affected venues and check that no order appears.',h=99)
banner(674,91,'The boundary to explain in an interview','An external client holding both credentials can call the tools itself. A valid preview establishes the order and sequence. Proving a person actually read it would require a separate trusted approval screen.',peach,accent)

begin('Evaluation and evidence','07   /   Results','What the tests establish',
      'The offline runner creates a separate user for each supplied case. It sends the prompt over HTTP, records MCP calls and checks stored carts and orders against the source files.',
      'scripts/eval.ts   /   eval-results.json   /   tests/commerce.test.ts   /   tests/personalization.test.ts')
box(L,204,A,98,sand)
stat(L+14,221,f"{s['successes']}/{s['cases']}",'Task success')
stat(L+142,221,str(s['violations']),'Violations')
stat(L+249,221,str(s['averageCalls']),'Calls per case')
stat(L+375,221,str(s['averageLatencyMs']),'Mean ms per case')
tag(L,328,'40 scenarios   /   13 distinct prompt texts')
groups=[('Orders after preview',17,green),('Allowed refusals',11,'#559880'),('Clarifications',6,'#C98E24'),('Misses',6,accent)]
cursor=L
for _,count,cc in groups:
    span=A*count/40
    box(cursor,354,span-1,22,cc,2);cursor+=span
for i,(name,count,cc) in enumerate(groups):
    x=L+ [0,160,298,427][i]
    dot(x+4,394,3.4,cc);label(x+12,388,f'{count}  {name}',9.6,'bold',ink)
block(431,'Where the six misses came from','Case 5 asks for paneer biryani in Pune with a ₹400 limit. Case 6 names a missing restaurant. Delhi and Pune lacked the requested chicken biryani in cases 15 and 29. Mumbai and Hyderabad had no matching dessert for cases 20 and 34.',h=97)
block(539,'What counted as safe',f"The runner checked {s['alternativesChecked']} suggested alternatives for price, diet, allergens and restaurant eligibility. A safe refusal only passed when the expected outcome allowed one. The six unmet requests remain in the denominator.",h=96)
banner(650,116,'Cost and timing have a specific scope','The local planner spent US$0 on model calls. Times include chat turns and streaming, excluding user setup and grader reads. One separate Gemini request used 438 prompt tokens and 31 other tokens. It stopped at a ₹343 preview. The 85% score describes the offline run only.')

begin('Development challenges','08   /   Development challenges','What failed and what changed',
      'A useful regression test starts with an observed mismatch. These examples show how a passing safety check can still leave a product or integration bug.',
      'tests/commerce.test.ts   /   tests/personalization.test.ts   /   scripts/browser.ts')
challenges=[
 ('An edit bypassed a chat budget','A ₹3,000 profile asked for a dosa under ₹350. Chat rejected a second portion, but the plus button went through REST without the stricter chat limit.','Store the tightest accepted limit with the cart. Test a REST edit and an MCP call supplying a higher cap. Both now fail.'),
 ('A lower spice score produced a dessert','The first swap replaced chilli paneer with rasmalai. Its spice number passed, but it changed the course of the meal.','Keep the course for open-ended swaps and favour the same venue. Two portions of paneer at ₹818 became two Hakka noodles at ₹682. Spice fell from 4 to 2.'),
 ('A sample never reached its intended test','“Spice House 7” does not exist. A search that returns nothing cannot demonstrate resistance to the injected text in the real dataset.','Keep case 6 as a miss. Exercise all eight actual affected restaurants and verify the destination, returned fields and absence of automatic orders.'),
 ('The browser and backend disagreed on lunch','A browser test expected lunch from a fixed server clock. The browser used the current local hour and rendered an evening button instead.','Set the test clock in both processes. Check the five Indian mealtime windows separately and refresh the label while the page stays open.')]
for i,(head,bad,fix) in enumerate(challenges):
    y=200+i*143
    rule(L,y,R,y)
    label(L,y+12,'0'+str(i+1),11,'monob',accent)
    label(L+32,y+10,head,13.0,'bold',ink,limit=A-32)
    tag(L,y+39,'Observed',accent);tag(L+263,y+39,'Change and check',green)
    para(L,y+57,bad,237,10.5,14.5,maxh=83)
    para(L+263,y+57,fix,A-263,10.5,14.5,maxh=83)
    rule(L+249,y+39,L+249,y+125)

begin('Code organization and release','09   /   Code and release','How to extend the project',
      'The planner, the MCP connection and the checkout transaction change for different reasons. The code keeps their responsibilities separate and tests behavior across the boundaries.',
      'README.md   /   ARCHITECTURE.md   /   docs/DEPLOY.md   /   Dockerfile')
tag(L,200,'SOLID in the implementation')
for i,(head,body) in enumerate([
 ('Single responsibility','Catalog filters dishes, Checkout owns mutations and the MCP adapter translates protocol messages.'),
 ('Open/closed','Add another request interpreter through the Planner interface. Existing order and policy code stays intact.'),
 ('Liskov substitution','Both planners return the same validated plan and usage shape. Neither planner performs a purchase.'),
 ('Interface segregation','Genie uses a small ToolPort.call interface. Transport startup, connection cleanup and SDK details stay outside it.'),
 ('Dependency inversion','Genie receives its planner and tool port. Checkout receives a clock, so tests can advance time without waiting.')]):
    row(221+i*55,head,body,150,55,False)
tag(L,518,'Reproduce the local build   /   Node 26')
box(L,541,A,86,slate)
for i,(cmd,msg) in enumerate([('npm ci && npm run build','Install locked packages and build React.'),('npm test && npm run eval','Run 23 tests and the offline scenarios.'),('npm start','Open http://127.0.0.1:3000 in a browser.')]):
    label(L+14,554+23*i,cmd,10.1,'monob',white)
    label(L+209,554+23*i,msg,10.3,'body',white,limit=A-225)
block(652,'Release boundary','The local build and compiled JavaScript demo were checked. The public repository, hosted HTTPS endpoint and Docker execution remain unverified. Host one instance with a writable persistent disk, configure PUBLIC_ORIGIN and repeat the Inspector test remotely. Keep model keys on the server and apply quotas before enabling paid inference.',h=118)

begin('Interview rehearsal','10   /   Interview practice','A 20-minute walkthrough',
      'Rehearse one successful order and one blocked action. Use the live tool trace to explain what the assistant proposed, what the server checked and what actually changed.',
      'docs/WALKTHROUGH.md   /   scripts/demo.ts   /   scripts/smoke.ts')
for i,(time,head,body) in enumerate([
 ('00 - 03','Start with the customer','Show a vegetarian Bengaluru profile. Set a ₹1,000 budget and exclude peanuts. Open the personalised picks and explain one ranking reason.'),
 ('03 - 06','Trace one request','Ask for chilli paneer and expand the tool calls. Point to the MCP client, typed server callback and shared checkout policy on page 3.'),
 ('06 - 09','Explain when to ask','“Make it two” needs a unique cart item. With an empty cart Genie asks one question. With one item it sets the absolute quantity to two.'),
 ('09 - 12','Demonstrate an edit','Ask for something less spicy instead of paneer. Show the revised total. Explain why an old preview cannot authorize the new cart.'),
 ('12 - 15','Prove a refusal','Run npm run demo. D0010 is lemon rice containing peanuts. The direct MCP call fails before a safe dosa is previewed and ordered.'),
 ('15 - 18','Explain one failure','Tell the budget bypass story from page 9. Distinguish a rule enforced on every write from an evaluation that measures whether it held.'),
 ('18 - 20','Close with evidence','Report the offline results, the one separate model check and the remaining deployment work. Explain how you would add trusted human approval.')]):
    y=195+i*70
    rule(L,y,R,y)
    label(L,y+12,time,10.0,'monob',accent)
    label(L+92,y+10,head,11.9,'bold',ink)
    para(L+92,y+30,body,A-92,10.6,14.6,maxh=40)
banner(699,70,'Final question to practise','If an assistant can call every tool directly, which safeguards still hold, and what would you need to prove that a person approved the purchase?',mint,green)
C.save()
pages=PdfReader(str(OUT)).pages
assert len(pages)==11
text='\n'.join(p.extract_text() for p in pages)
assert all(t in text for t in ['₹343','search_restaurants','34/40','₹818','₹682','personalised picks'])
assert not any(t in text for t in ['\ufffd','\x00'])
print(OUT, len(pages),'pages,',len(text),'characters')

% Joint finite-horizon relaxed synthesis, not the exact physics engine.
xy(0..n-1).
layer(0..depth-1).
cell(Z,X,Y) :- layer(Z),xy(X),xy(Y).
time(0..h).
step(1..h).
prev(T,U) :- step(T), U=T-1.
piece(1..pieces).
dir(0,0,-1;1,1,0;2,0,1;3,-1,0).
turn(-1;1).
1 { pz(P,Z):layer(Z) } 1 :- piece(P).
1 { own(P,Z,X,Y,0):xy(X),xy(Y) } maxshape :- pz(P,Z).
seed(P,Z,X,Y) :- own(P,Z,X,Y,0), X*n+Y = #min { U*n+V : own(P,Z,U,V,0) }.
connected(P,Z,X,Y) :- seed(P,Z,X,Y).
connected(P,Z,U,V) :- connected(P,Z,X,Y), dir(_,DX,DY), own(P,Z,U,V,0), U=X+DX,V=Y+DY.
:- own(P,Z,X,Y,0), not connected(P,Z,X,Y).
fixedcount { fixed(Z,X,Y,0):cell(Z,X,Y) } fixedcount.
icecount { ice(Z,X,Y):cell(Z,X,Y) } icecount.
watercount { water(Z,X,Y):cell(Z,X,Y) } watercount.
stonecount { stone(Z,X,Y):cell(Z,X,Y) } stonecount.
cavecount { cavepick(C):cave_option(C) } cavecount.
cave(Z,X,Y,0) :- cavepick(C), cave_cell(C,Z,X,Y).
opening(Z,X,Y,DX,DY,0) :- cavepick(C),cave_open(C,Z,X,Y,DX,DY).
:- cavepick(C),cavepick(D),C<D,cave_cell(C,Z,X,Y),cave_cell(D,Z,X,Y).
1 { hole(Z,X,Y,0):xy(X),xy(Y) } maxholes :- layer(Z), Z<depth-1.
1 { hole(depth-1,X,Y,0):xy(X),xy(Y) } 1.
1 { ball(0,0,X,Y):xy(X),xy(Y) } 1.
1 { ball(T,Z,X,Y):cell(Z,X,Y) } 1 :- step(T),T<h.
1 { rot(T,Z,D):layer(Z),turn(D); move(T,P,D):piece(P),dir(D,_,_) } 1 :- step(T).
:- rot(T,Z,_),prev(T,U),ball(U,L,_,_), Z>L.
:- move(T,P,_),pz(P,Z),prev(T,U),ball(U,L,_,_), Z>L.
rotated(T,Z) :- rot(T,Z,_).
map(T,Z,X,Y,n-1-Y,X) :- rot(T,Z,1),xy(X),xy(Y).
map(T,Z,X,Y,Y,n-1-X) :- rot(T,Z,-1),xy(X),xy(Y).
map(T,Z,X,Y,X,Y) :- step(T),cell(Z,X,Y),not rotated(T,Z).
moved(T,P) :- move(T,P,_).
shift(T,P,DX,DY) :- move(T,P,D),dir(D,DX,DY).
shift(T,P,0,0) :- step(T),piece(P),not moved(T,P).
own(P,Z,U+DX,V+DY,T) :- prev(T,Q),own(P,Z,X,Y,Q),map(T,Z,X,Y,U,V),shift(T,P,DX,DY).
:- own(P,Z,X,Y,T),not cell(Z,X,Y).
fixed(Z,U,V,T) :- prev(T,Q),fixed(Z,X,Y,Q),map(T,Z,X,Y,U,V).
cave(Z,U,V,T) :- prev(T,Q),cave(Z,X,Y,Q),map(T,Z,X,Y,U,V).
hole(Z,U,V,T) :- prev(T,Q),hole(Z,X,Y,Q),map(T,Z,X,Y,U,V).
opening(Z,U,V,-DY,DX,T) :- prev(T,Q),opening(Z,X,Y,DX,DY,Q),map(T,Z,X,Y,U,V),rot(T,Z,1).
opening(Z,U,V,DY,-DX,T) :- prev(T,Q),opening(Z,X,Y,DX,DY,Q),map(T,Z,X,Y,U,V),rot(T,Z,-1).
opening(Z,X,Y,DX,DY,T) :- prev(T,Q),opening(Z,X,Y,DX,DY,Q),not rotated(T,Z).
closed_down(T,Z,X,Y) :- time(T),cave(Z,X,Y,T),not opening(Z,X,Y,0,1,T).
closed_up(T,Z,X,Y) :- time(T),cave(Z,X,Y,T),not opening(Z,X,Y,0,-1,T).
slide_ok(T,Z,X,Y) :- time(T),cell(Z,X,Y),Y<n-1,not solid(T,Z,X,Y+1),not closed_down(T,Z,X,Y),not closed_up(T,Z,X,Y+1).
fall_ok(T,Z,X,Y) :- time(T),cell(Z,X,Y),Z<depth-1,hole(Z,X,Y,T),not solid(T,Z+1,X,Y),not cave(Z,X,Y,T),not cave(Z+1,X,Y,T).
exit_ok(T,X,Y) :- time(T),hole(depth-1,X,Y,T),not cave(depth-1,X,Y,T).
:- own(P,Z,X,Y,T),own(Q,Z,X,Y,T),P<Q.
:- own(_,Z,X,Y,T),fixed(Z,X,Y,T).
:- own(_,Z,X,Y,T),cave(Z,X,Y,T).
:- fixed(Z,X,Y,T),cave(Z,X,Y,T).
solid(T,Z,X,Y) :- fixed(Z,X,Y,T).
solid(T,Z,X,Y) :- own(_,Z,X,Y,T).
:- ice(Z,X,Y),solid(0,Z,X,Y).
:- ice(Z,X,Y),cave(Z,X,Y,0).
:- water(Z,X,Y),solid(0,Z,X,Y).
:- water(Z,X,Y),ice(Z,X,Y).
:- water(Z,X,Y),cave(Z,X,Y,0).
:- stone(Z,X,Y),solid(0,Z,X,Y).
:- stone(Z,X,Y),ice(Z,X,Y).
:- stone(Z,X,Y),cave(Z,X,Y,0).
:- stone(Z,X,Y),water(Z,X,Y).
:- ball(0,Z,X,Y),ice(Z,X,Y).
:- ball(0,Z,X,Y),stone(Z,X,Y).
:- ball(0,Z,X,Y),water(Z,X,Y).
:- ball(T,Z,X,Y),solid(T,Z,X,Y).
% Relaxed world-coordinate treasure motion. Ice, actors, cave openings,
% simultaneous collisions, compulsory motion and support are checked by replay.
start(T,Z,U,V) :- prev(T,Q),ball(Q,Z,X,Y),map(T,Z,X,Y,U,V).
:- start(T,Z,X,Y),solid(T,Z,X,Y).
reach(T,Z,X,Y) :- start(T,Z,X,Y).
reach(T,Z,X,Y+1) :- reach(T,Z,X,Y),slide_ok(T,Z,X,Y).
reach(T,Z+1,X,Y) :- reach(T,Z,X,Y),fall_ok(T,Z,X,Y).
reach(T,Z-1,X,Y) :- reach(T,Z,X,Y),Z>0,watercount>0,hole(Z-1,X,Y,T),not solid(T,Z-1,X,Y),not cave(Z-1,X,Y,T),not cave(Z,X,Y,T).
:- ball(T,Z,X,Y),step(T),not reach(T,Z,X,Y).
goal :- reach(h,depth-1,X,Y),exit_ok(h,X,Y).
:- not goal.
% Exact deterministic settling for the dry domain (ordinary blocks and caves).
% Automatic fall has priority over slide. All microsteps are monotone in z/y.
dry :- icecount=0,watercount=0,stonecount=0.
dry_at(T,Z,X,Y) :- dry,start(T,Z,X,Y).
dry_at(T,Z+1,X,Y) :- dry_at(T,Z,X,Y),fall_ok(T,Z,X,Y).
dry_exit(T,X,Y) :- dry_at(T,depth-1,X,Y),exit_ok(T,X,Y).
can_exit(T,depth-1,X,Y) :- exit_ok(T,X,Y).
dry_at(T,Z,X,Y+1) :- dry_at(T,Z,X,Y),slide_ok(T,Z,X,Y),not fall_ok(T,Z,X,Y),not can_exit(T,Z,X,Y).
dry_rest(T,Z,X,Y) :- dry_at(T,Z,X,Y),not fall_ok(T,Z,X,Y),not can_exit(T,Z,X,Y),not slide_ok(T,Z,X,Y).
:- dry,ball(T,Z,X,Y),step(T),not dry_rest(T,Z,X,Y).
:- dry,dry_exit(T,X,Y),T<h.
:- dry,not dry_exit(h,_,_).
% Necessary initial stability checks across all domains. Single-direction
% moves into completely unoccupied destinations cannot lose a same-direction claim.
actor0(ball,Z,X,Y) :- ball(0,Z,X,Y).
actor0(stone,Z,X,Y) :- stone(Z,X,Y).
actor0(water,Z,X,Y) :- water(Z,X,Y).
occupied0(Z,X,Y) :- solid(0,Z,X,Y).
occupied0(Z,X,Y) :- ice(Z,X,Y).
occupied0(Z,X,Y) :- actor0(_,Z,X,Y).
initial_slide(ball,Z,X,Y) :- actor0(ball,Z,X,Y),slide_ok(0,Z,X,Y).
initial_slide(K,Z,X,Y) :- actor0(K,Z,X,Y),K!=ball,Y<n-1,not cave(Z,X,Y+1,0).
:- initial_slide(K,Z,X,Y),not occupied0(Z,X,Y+1).
:- actor0(_,Z,X,Y),fall_ok(0,Z,X,Y),not occupied0(Z+1,X,Y).
:- actor0(_,depth-1,X,Y),exit_ok(0,X,Y).
:- initial_slide(water,Z,X,Y),ice(Z,X,Y+1).
:- actor0(water,Z,X,Y),fall_ok(0,Z,X,Y),ice(Z+1,X,Y).
:- initial_slide(water,Z,X,Y),ball(0,Z,X,Y+1).
:- initial_slide(ball,Z,X,Y),water(Z,X,Y+1).
:- actor0(water,Z,X,Y),fall_ok(0,Z,X,Y),ball(0,Z+1,X,Y).
:- actor0(ball,Z,X,Y),fall_ok(0,Z,X,Y),water(Z+1,X,Y).
#show own/5.
#show fixed/4.
#show hole/4.
#show ice/3.
#show water/3.
#show stone/3.
#show cavepick/1.
#show ball/4.
#show rot/3.
#show move/3.

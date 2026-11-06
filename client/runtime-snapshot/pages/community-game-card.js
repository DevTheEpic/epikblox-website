import {inNativeApp} from '../native-app.js';
export function communityGameCard(game,page=document){
  const make=(tag,cls,text)=>{const e=page.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
  const link=(href,text,cls)=>{const a=make('a',cls,text);a.href=href;return a;};
  const card=make('article','Game');card.dataset.name=game.name;card.dataset.category='explore';
  const preview=link(game.url,undefined,'GameThumbnail'),image=make('img','place-art');image.src=game.thumbnail;image.alt=game.name+' map';image.width=160;image.height=100;image.loading='lazy';image.onerror=()=>{image.onerror=null;image.src='/assets/game-thumbnail-fallback.svg';};preview.append(image);
  const details=make('div','GameDetails'),heading=make('h3','GameName');heading.append(link(game.url,game.name));
  const players=make('p','game-activity','Loading active players…');players.dataset.playerCount=game.ratingId;
  const rating=make('p','game-card-rating','Loading rating…');rating.dataset.ratingSummary=game.ratingId;
  const author=make('p');author.append('By ',game.creatorId?link('/users/'+game.creatorId,game.creator):make('span','',game.creator));
  const app=inNativeApp();
  const actions=make('p');actions.append(link(game.url,'View game'),' · ',link(app?game.playURL:'/download',app?'Play':'Get the app'));
  details.append(heading,players,rating,author,actions);
  if(!app)details.append(make('p','game-platform','Player-made games require the EpikBlox app.'));
  card.append(preview,details);return card;
}

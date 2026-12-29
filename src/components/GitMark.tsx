import github from '@lobehub/icons-static-svg/icons/github.svg'

export function GitMark({size=36}:{size?:number}){
  return <span aria-hidden className="git-mark" style={{width:size,height:size}}><img alt="" src={github}/></span>
}

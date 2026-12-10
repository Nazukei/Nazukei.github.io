export const OLD = {
  active:"profil-fictif-1",
  profiles:[
    {
      id:"profil-fictif-1",name:"Profil fictif A",rotation:0,days:[false,true,true,true,true,true,false],
      settings:{rest:98,step:5,autoChrono:true},brands:["Technogym","Matrixx"],lastBrand:"Technogym",
      setups:{"Technogym§Presse à cuisses":"Siège fictif 4","Matrixx§Presse à cuisses":"Siège fictif 2"},
      sessions:[
        {id:"seance-1",name:"Ischio",abbr:"IS",exercises:[
          {id:"ex-presse",name:"Presse à cuisses",sets:4,reps:"7,7,6,6",weight:74,step:3,rest:123,link:true},
          {id:"ex-leg",name:"Leg curl assis",sets:2,reps:12,rest:80},
        ]},
        {id:"seance-2",name:"Pec-Épaule",exercises:[{id:"ex-pec",name:"Développé couché prise serrée",sets:3,reps:10}]},
        {id:"seance-3",name:"Dos",exercises:[]},{id:"seance-4",name:"Quadriceps",exercises:[]},{id:"seance-5",name:"Bras",exercises:[]},
      ],
      history:[
        {id:"historique-1",sessionId:"seance-1",sessionName:"Ischio",brand:"Technogym",date:1700000000000,note:"Observation fictive",
          minutes:60,items:[{name:"Presse à cuisses",setup:"Siège fictif 4",note:"Série fictive",sets:[{w:42,r:7},{w:25,r:8,drop:true}]}]},
        {id:"historique-2",sessionId:"seance-2",sessionName:"Pec-Épaule",brand:"Matrixx",date:1701000000000,note:"Autre observation fictive",
          minutes:50,items:[{name:"Développé couché prise serrée",sets:[{w:30,r:9}]}]},
      ],
    },
    {id:"profil-fictif-2",name:"Profil fictif B",sessions:[],rotation:0,history:[]},
  ],
};

import{Q as t,aw as o,ax as l,R as n,aj as s}from"./index-BzAQ5jBh.js";function u(r){return t({queryKey:["differential-alerts",r],queryFn:async()=>{if(!r)return[];const{data:e,error:a}=await n.from("differential_alerts").select(`
          *,
          player:players(
            id,
            web_name,
            position,
            price,
            form,
            selected_by_percent,
            teams(name, short_name)
          )
        `).eq("gameweek_id",r).eq("is_active",!0).order("confidence",{ascending:!1});if(a)throw a;return e},enabled:!!r})}function f(){return t({queryKey:["news-articles"],queryFn:async()=>{const{data:r,error:e}=await n.from("news_articles").select("*").order("scraped_at",{ascending:!1}).limit(20);if(e)throw e;return r}})}function y(r){return t({queryKey:["player-hype",r],queryFn:async()=>{if(!r)return[];const{data:e,error:a}=await n.from("player_hype").select(`
          *,
          player:players(
            id,
            web_name,
            position,
            teams(name, short_name)
          )
        `).eq("gameweek_id",r).order("hype_score",{ascending:!1}).limit(20);if(a)throw a;return e},enabled:!!r})}function d(){const r=o();return l({mutationFn:async()=>{var a;const e=await n.functions.invoke("scrape-fpl-news",{body:{}});if(e.error)throw e.error;if((a=e.data)!=null&&a.error)throw new Error(e.data.error);return e.data},onSuccess:e=>{r.invalidateQueries({queryKey:["news-articles"]}),r.invalidateQueries({queryKey:["player-hype"]}),s.success(`Scraped ${e.articles_scraped} articles, found ${e.players_mentioned} player mentions!`)},onError:e=>{console.error("Failed to scrape news:",e),s.error(e instanceof Error?e.message:"Failed to scrape news")}})}function p(){const r=o();return l({mutationFn:async e=>{var i;const a=await n.functions.invoke("analyze-differentials",{body:{gameweek_id:e}});if(a.error)throw a.error;if((i=a.data)!=null&&i.error)throw new Error(a.data.error);return a.data},onSuccess:e=>{r.invalidateQueries({queryKey:["differential-alerts"]}),s.success(`Generated ${e.alerts_generated} differential alerts!`)},onError:e=>{console.error("Failed to analyze differentials:",e),s.error(e instanceof Error?e.message:"Failed to analyze differentials")}})}export{y as a,d as b,p as c,f as d,u};
